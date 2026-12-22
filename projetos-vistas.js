/* ==========================================================================
   Projetos & Vistas Interativas — Pranchas (Cortes/Fechamentos/TAGs),
   Cadernos de Fabricação e Maquete 3D integrados ao Controle de Spools
   ========================================================================== */
(function () {
  'use strict';

  const CATALOG_URL = './assets/projetos/catalog.json';
  const PDFJS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const PROJECTS_CACHE_NAME = 'datacenter-omnia-projetos-v2';
  const CATALOG_CACHE_KEY = 'obraflow_proj_catalog_cache_v1';
  const MANIFEST_CACHE_PREFIX = 'obraflow_proj_manifest_cache_v1_';
  const MARKUPS_STORE_KEY = 'obraflow_prancha_markups_v1';
  const MARKUPS_PENDING_SYNC_KEY = 'obraflow_prancha_markups_pending_v1';
  const MARKUPS_META_KEY = 'prancha_2d_markups_v1';
  const CHILLER_STORE_KEY = 'obraflow_proj_chillers_v1';
  const CHILLER_PENDING_SYNC_KEY = 'obraflow_proj_chillers_pending_v1';
  const CHILLER_META_KEY = 'prancha_chiller_config_v1';
  const CHILLER_ACTIVE_UNIT_KEY = 'obraflow_proj_active_chiller_v1';
  const HIDDEN_DOCS_KEY = 'obraflow_proj_hidden_docs_v1';
  const DOC_KIND_OVERRIDES_KEY = 'obraflow_proj_doc_kind_overrides_v1';
  const DOC_NAME_OVERRIDES_KEY = 'obraflow_proj_doc_name_overrides_v1';
  const COPIES_STORE_KEY = 'obraflow_prancha_copies_v1';
  const COPY_PDF_DB = 'obraflow_copy_pdfs_v1';
  const COPY_PDF_STORE = 'pdfs';

  const STATUS_META = {
    'not-started': { label: 'Pendente', icon: '⚪', css: '#64748b', bg: '#f1f5f9', border: '#94a3b8', stroke: '#94a3b8' },
    received: { label: 'Recebido', icon: '🟡', css: '#b45309', bg: '#fef3c7', border: '#f59e0b', stroke: '#f59e0b' },
    'received-today': { label: 'Recebido Hoje', icon: '🟠', css: '#c2410c', bg: '#ffedd5', border: '#f97316', stroke: '#f97316' },
    'received-partial': { label: 'Recebido Parcial', icon: '🟡', css: '#b45309', bg: '#fef3c7', border: '#d97706', stroke: '#f59e0b' },
    installed: { label: 'Instalado', icon: '🟢', css: '#15803d', bg: '#dcfce7', border: '#16a34a', stroke: '#22c55e' },
    'installed-today': { label: 'Instalado Hoje', icon: '🔵', css: '#1d4ed8', bg: '#dbeafe', border: '#2563eb', stroke: '#2563eb' },
    rejected: { label: 'Reprovado', icon: '🔴', css: '#b91c1c', bg: '#fee2e2', border: '#ef4444', stroke: '#ef4444' },
    returned: { label: 'Devolvido', icon: '↩️', css: '#c2410c', bg: '#ffedd5', border: '#f97316', stroke: '#f97316' },
    unregistered: { label: 'Sem cadastro', icon: '⬜', css: '#475569', bg: '#f8fafc', border: '#94a3b8', stroke: '#94a3b8' }
  };

  /* ================= Estado do Módulo ================= */
  let rootContainer = null;
  let catalog = null;
  let manifests = new Map(); // dhId -> manifest JSON
  let customDocs = []; // PDFs avulsos carregados pelo usuário na sessão
  let revOverrides = new Map(); // docId -> revisão substituta salva no IndexedDB (preserva ID e marcações)
  let activeDhId = localStorage.getItem('obraflow_proj_dh_v1') || 'dh-04';
  let activeMode = 'pranchas'; // Abre sempre na Vista 2D fiel ao projeto por padrão
  let activePranchaId = null;
  let activeCadernoId = null;
  let isFullscreen = false;
  const _savedSideCollapsed = localStorage.getItem('obraflow_proj_side_collapsed_v1');
  let sideCollapsed = _savedSideCollapsed !== null
    ? _savedSideCollapsed === 'true'
    : (typeof window !== 'undefined' && window.innerWidth <= 1180);
  let barsCollapsed = false;

  // Estado da Prancha (PDF vetorial + hotspots)
  let pranchaPdfDoc = null;
  let pranchaPdfPage = null;
  let pranchaBaseScale = 1;
  let pranchaPageNum = 1;
  let pranchaNumPages = 1;
  let pranchaBaseW = 1000;
  let pranchaBaseH = 700;
  let pranchaZoom = 1;
  let pranchaPanX = 0;
  let pranchaPanY = 0;
  let pranchaTags = []; // [{ tag, xPct, yPct, wPct, hPct, raw }]
  let pranchaTagSectorHintMap = new Map(); // normalizedTag -> 'fw-a' | 'fw-b' (quando ambos existem na mesma prancha)
  let pranchaIsFanWallSheet = false;
  let pranchaTextItems = []; // [{ str, xPct, yPct }]
  let pranchaDetectedChillers = []; // [{ id, xPct, yPct }] detectados automaticamente no PDF (ex: CH-4-4.3-1)
  let pranchaShowHotspots = true;
  let pranchaTagStyle = 'clean'; // 'clean' (realce exato sem sobreposição) | 'pill' (etiqueta compacta)
  let pranchaMarkMode = false;
  let pranchaTool = 'pan'; // 'pan' | 'mark' | 'pipe' | 'region' | 'text'
  let pranchaMarkStatus = 'installed-today';
  let pranchaPipeThickness = 1.4; // Espessura no viewBox da prancha (1.4 = fino/2", 2.8 = médio 4-6", 4.8 = grosso 8-14")
  let pranchaTextColor = '#dc2626';
  let pranchaTextSize = 11; // Tamanho no viewBox da prancha (8 = pequeno, 11 = médio, 16 = grande)
  let draggingTextMarkup = null;
  let pranchaSelectedTag = null;
  let pranchaSelectedMarkupId = null;
  let pranchaTagSearch = '';
  let pranchaStatusFilter = 'all';
  let pranchaKindFilter = 'all'; // 'all' | 'straight' | 'derivation' | 'spools' | 'cavalete'
  let pranchaActiveVistaId = 'geral';
  let hiResTimer = null;
  let hiResRenderTask = null;
  let pranchaBaseRenderTask = null;
  let hiResToken = 0;
  let pranchaTransformRaf = 0;
  let pranchaInteracting = false;
  let lastAppliedInvScale = '';
  let lastAppliedZoomText = '';
  let lastViewportDragEndMs = 0;
  const hiResHeavyPageKeys = new Set();

  function isTouchOrTabletDevice() {
    try {
      if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true;
      if ((navigator.maxTouchPoints || 0) > 0 && window.innerWidth <= 1400) return true;
      if (/iPad|Android|Tablet|PlayBook|Silk/i.test(navigator.userAgent || '')) return true;
    } catch (_) { }
    return false;
  }

  // Marcações de tubos (<=2" ou vinculados a TAG) e regiões de cavaletes salvas (Local + Supabase)
  let markupsMap = {}; // id -> markupObj (manuais / salvos)
  let autoTracedByTag = new Map(); // pranchaKey::tag -> markupObj automático gerado ao abrir a prancha
  let markupsSyncTimer = null;
  let markupsLoadedRemote = false;
  let draftShape = null; // desenho em andamento no SVG

  // Modo Cópia / Rascunho Isolado (100% local, nunca altera marcação oficial nem nuvem)
  let copySessionsMap = {}; // copyId -> copySessionObj
  let activeCopyId = null;
  let activeCopyDoc = null; // doc sintético quando a cópia usa PDF avulso local
  let copyReturnContext = null; // { dhId, mode, pranchaId, chillerUnitId } para voltar exatamente de onde veio

  // Modo Chiller (Prancha Típica 14x: 7 Sul + 7 Norte + Pins clicáveis na Planta Geral)
  let chillerConfigMap = {}; // dhId -> { dhId, typicalPranchaId, typicalPranchaCode, typicalTags[], generalPranchaId, generalPranchaCode, units[], pins{}, updatedAt }
  let activeChillerUnitId = localStorage.getItem(CHILLER_ACTIVE_UNIT_KEY) || 'CH-S01';
  let typicalChillerViewportState = null; // { pranchaId, zoom, panX, panY } mantém posição/zoom ao trocar de Chiller
  let chillerPinEditMode = false;
  let chillerSyncTimer = null;
  let chillerLoadedRemote = false;
  let chillerSyncInFlight = null;
  let chillerAutoEnsureGuard = new Set(); // evita loop reentrante por dhId+assinatura

  // Estado do Caderno de Fabricação
  let cadernoPdfDoc = null;
  let cadernoPageNum = 1;
  let cadernoNumPages = 1;
  let cadernoZoom = 1.15;
  let cadernoPageTags = [];
  let cadernoTagIndexCache = new Map(); // fileKey -> Map(tag -> pageNum)
  let supportInfoCache = new Map(); // baseCode (ex: ST-0011) -> { code, cadernoId, cadernoCode, page, numPages, diameter, structure, fixation, environments, totalQty, heightNote }
  let spoolInfoCache = new Map(); // normalized tag (ex: 8000) -> { tag, cadernoId, cadernoCode, dhId, page, numPages, diameter, lengthMm, lengthMeters, qty, extremidades, material, tubes, connections, ambiente, source, priority }
  let spoolCadernoIndexedKeys = new Set(); // fileKeys já indexados por completo para spools
  let spoolLookupInFlight = new Map(); // cleanTag -> Promise
  let supportCadernoIndexedKeys = new Set(); // fileKeys já indexados por completo
  let supportLookupInFlight = new Map(); // baseCode -> Promise
  let cadernoIndexing = false;

  // Controle de carregamento
  let pdfjsPromise = null;
  let pranchaRenderToken = 0;
  let cadernoRenderToken = 0;
  let tagPreviewRenderToken = 0;
  let tagPreviewPdfCache = new Map(); // fKey -> PDFDocumentProxy (máx 3 abertos)
  let tagPreviewImgCache = new Map(); // `${fKey}::p${page}::w${w}` -> { dataUrl, numPages }
  let keyHandler = null;

  /* ================= Utilitários ================= */
  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function safeLocalSet(key, value) {
    try { localStorage.setItem(key, value); } catch (_) { }
  }

  function $(id) {
    return document.getElementById(id);
  }

  function normalizeTag(raw) {
    return String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
  }

  function isValveTagCode(raw) {
    const clean = String(raw || '').trim().replace(/\s*#\d+$/, '').trim();
    return /^(?:VBO|VEF|VBL|VRE|VGV|VGL|VRT|VMO|VPC|VPR|VAG|EV)-[A-Z0-9]+(?:[.-][A-Z0-9]+)+/i.test(clean);
  }

  function getValveMarkupKey(tag) {
    return `valve::${activeDhId || 'dh-04'}::${activePranchaId || 'none'}::${normalizeTag(tag)}`;
  }

  function extractSheetCodeId(codeOrTitle) {
    const s = String(codeOrTitle || '').trim();
    if (!s) return '';
    const m = s.match(/\b(\d{4}-\d+\.\d{2})\b/);
    return m ? m[1] : '';
  }

  function getActivePranchaKeySet() {
    const keys = new Set();
    const primary = getActivePranchaKey();
    keys.add(primary);
    const unit = getActiveChillerUnit();
    const unitPart = unit ? `::unit::${unit.id}` : '';
    const supPrefix = isSupportMode() ? 'sup::' : '';
    const curPrancha = getActiveSheetList().find(p => String(p.id) === String(activePranchaId));
    if (curPrancha) {
      const sheetCodeId = extractSheetCodeId(curPrancha.code || curPrancha.title || curPrancha.file);
      if (sheetCodeId && sheetCodeId !== String(activePranchaId || '')) {
        keys.add(`${supPrefix}${activeDhId}::${sheetCodeId}::p${pranchaPageNum}${unitPart}`);
      }
      if (curPrancha.legacyId && String(curPrancha.legacyId) !== String(activePranchaId || '')) {
        keys.add(`${supPrefix}${activeDhId}::${curPrancha.legacyId}::p${pranchaPageNum}${unitPart}`);
      }
    }
    return keys;
  }

  function isMarkupOnActivePrancha(m) {
    if (!m || m.deleted) return false;
    if (isCopyMode()) {
      return !m.pageNum || m.pageNum === pranchaPageNum;
    }
    const keySet = getActivePranchaKeySet();
    if (keySet.has(m.pranchaKey)) return true;
    const curPrancha = getActiveSheetList().find(p => String(p.id) === String(activePranchaId));
    if (curPrancha && m.pranchaCode) {
      const curCode = extractSheetCodeId(curPrancha.code) || normalizeTag(curPrancha.code);
      const mkCode = extractSheetCodeId(m.pranchaCode) || normalizeTag(m.pranchaCode);
      if (curCode && mkCode && curCode === mkCode) {
        const unit = getActiveChillerUnit();
        const unitPart = unit ? `::unit::${unit.id}` : '';
        const supPrefix = isSupportMode() ? 'sup::' : '';
        const expectedPrefix = `${supPrefix}${activeDhId}::`;
        const expectedSuffix = `::p${pranchaPageNum}${unitPart}`;
        if (String(m.pranchaKey || '').startsWith(expectedPrefix) && String(m.pranchaKey || '').endsWith(expectedSuffix)) {
          return true;
        }
      }
    }
    return false;
  }

  function findValveStatusRecord(tag) {
    const norm = normalizeTag(tag);
    if (!norm) return null;
    const store = getActiveMarkupsStore();
    const direct = store[getValveMarkupKey(tag)];
    if (direct && !direct.deleted) return direct;
    if (!isCopyMode()) {
      const curPrancha = getActiveSheetList().find(p => String(p.id) === String(activePranchaId));
      const sheetCodeId = curPrancha ? extractSheetCodeId(curPrancha.code || curPrancha.title || curPrancha.file) : '';
      if (sheetCodeId) {
        const legacyDirect = store[`valve::${activeDhId || 'dh-04'}::${sheetCodeId}::${norm}`];
        if (legacyDirect && !legacyDirect.deleted) return legacyDirect;
      }
    }
    for (const m of Object.values(store || {})) {
      if (!m || m.deleted || m.kind !== 'valve-status') continue;
      if (isMarkupOnActivePrancha(m) && normalizeTag(m.tag) === norm) return m;
    }
    return null;
  }

  function stripTagInstanceSuffix(raw) {
    return String(raw || '')
      .replace(/-CH-[A-Z0-9]+(?:[-.][A-Z0-9]+)*$/i, '')
      .replace(/\s*#\d+$/, '')
      .trim();
  }

  function todayLocalStr() {
    if (typeof getLocalDateStr === 'function') return getLocalDateStr();
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
  }

  function yesterdayLocalStr() {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
  }

  function extractDateYmd(raw) {
    if (!raw) return '';
    const s = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function isSpoolInstalledToday(sp) {
    if (!sp || sp.status !== 'installed') return false;
    const today = todayLocalStr();
    const dt = extractDateYmd(sp.installedDate || sp.statusDate || sp.completedDate || sp.updatedAt);
    return dt === today;
  }

  function isSpoolReceivedToday(sp) {
    if (!sp || sp.status !== 'received') return false;
    const today = todayLocalStr();
    const dt = extractDateYmd(sp.receivedDate || sp.statusDate || sp.updatedAt);
    return dt === today;
  }

  function getVisualStatusKey(sp) {
    if (!sp) return 'unregistered';
    if (sp.status === 'installed') return isSpoolInstalledToday(sp) ? 'installed-today' : 'installed';
    if (sp.status === 'received') return isSpoolReceivedToday(sp) ? 'received-today' : 'received';
    return sp.status || 'not-started';
  }

  /* ================= Persistência de Marcações 2D (Tubos & Cavaletes) ================= */
  function loadMarkupsLocal() {
    try {
      const raw = localStorage.getItem(MARKUPS_STORE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      markupsMap = parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      markupsMap = {};
    }
  }

  function saveMarkupsLocal() {
    try {
      localStorage.setItem(MARKUPS_STORE_KEY, JSON.stringify(markupsMap));
    } catch (e) {
      try {
        localStorage.removeItem('obraflow_spool_backups_v1');
        localStorage.removeItem('obraflow_spool_geom_cache_v1');
        localStorage.removeItem('obraflow_spool_geom_cache_v2');
        localStorage.removeItem('obraflow_proj_caderno_geom_v1');
        localStorage.setItem(MARKUPS_STORE_KEY, JSON.stringify(markupsMap));
      } catch (retryErr) {
        console.warn('ProjetosVistas: falha ao salvar marcações localmente', retryErr);
      }
    }
  }

  function mergeMarkups(localObj, remoteObj) {
    const merged = Object.assign({}, remoteObj || {});
    Object.entries(localObj || {}).forEach(([k, v]) => {
      if (!v) return;
      const r = merged[k];
      if (!r || String(v.updatedAt || '') >= String(r.updatedAt || '')) {
        merged[k] = v;
      }
    });
    return merged;
  }

  function hasPendingMarkupsSync() {
    try { return localStorage.getItem(MARKUPS_PENDING_SYNC_KEY) === '1'; } catch (_) { return false; }
  }

  function setPendingMarkupsSync(pending) {
    try {
      if (pending) localStorage.setItem(MARKUPS_PENDING_SYNC_KEY, '1');
      else localStorage.removeItem(MARKUPS_PENDING_SYNC_KEY);
    } catch (_) { }
    try { window.ObraflowOfflineSync?.refresh?.(); } catch (_) { }
  }

  let markupsSyncInFlight = null;

  async function pullMarkupsRemote() {
    if (typeof supabaseRestRequest !== 'function' || navigator.onLine === false) return;
    if (hasPendingMarkupsSync()) {
      await syncMarkupsNow();
      return;
    }
    try {
      const rows = await supabaseRestRequest(`app_metadata?key=eq.${MARKUPS_META_KEY}&select=value`, {
        method: 'GET',
        queueOffline: false,
        flushPending: false,
        timeoutMs: 12000
      });
      const remoteVal = Array.isArray(rows) && rows[0]?.value?.markups ? rows[0].value.markups : null;
      if (remoteVal && typeof remoteVal === 'object') {
        const hasLocalOnly = Object.keys(markupsMap || {}).some(k => {
          const lv = markupsMap[k];
          if (!lv) return false;
          const rv = remoteVal[k];
          return !rv || String(lv.updatedAt || '') > String(rv.updatedAt || '');
        });
        markupsMap = mergeMarkups(markupsMap, remoteVal);
        saveMarkupsLocal();
        markupsLoadedRemote = true;
        renderPranchaHotspots();
        renderPranchaMarkups();
        renderPranchaTagsPanel();
        if (hasLocalOnly) {
          syncMarkupsNow();
        }
      } else if (Object.keys(markupsMap || {}).length > 0) {
        syncMarkupsNow();
      }
    } catch (e) {
      console.warn('ProjetosVistas: aviso ao buscar marcações remotas:', e);
    }
  }

  async function syncMarkupsNow() {
    if (markupsSyncInFlight) return markupsSyncInFlight;
    if (typeof supabaseRestRequest !== 'function' || navigator.onLine === false) return false;
    markupsSyncInFlight = (async () => {
      try {
        const rows = await supabaseRestRequest(`app_metadata?key=eq.${MARKUPS_META_KEY}&select=value`, {
          method: 'GET',
          queueOffline: false,
          flushPending: false,
          timeoutMs: 12000
        });
        const remoteVal = Array.isArray(rows) && rows[0]?.value?.markups ? rows[0].value.markups : {};
        markupsMap = mergeMarkups(markupsMap, remoteVal);
        saveMarkupsLocal();
        await supabaseRestRequest('app_metadata?on_conflict=key', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify({
            key: MARKUPS_META_KEY,
            value: {
              version: 1,
              updatedAt: new Date().toISOString(),
              updatedBy: window.currentUser?.name || 'Operador',
              markups: markupsMap
            }
          }),
          queueOffline: false,
          timeoutMs: 15000
        });
        markupsLoadedRemote = true;
        setPendingMarkupsSync(false);
        renderPranchaHotspots();
        renderPranchaMarkups();
        renderPranchaTagsPanel();
        return true;
      } catch (e) {
        console.warn('ProjetosVistas: falha ao sincronizar marcações no Supabase (ficarão salvas offline):', e);
        return false;
      } finally {
        markupsSyncInFlight = null;
      }
    })();
    return markupsSyncInFlight;
  }

  function scheduleMarkupsSync() {
    saveMarkupsLocal();
    setPendingMarkupsSync(true);
    if (markupsSyncTimer) clearTimeout(markupsSyncTimer);
    if (navigator.onLine === false) return;
    markupsSyncTimer = setTimeout(() => {
      markupsSyncTimer = null;
      syncMarkupsNow();
    }, 350);
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && hasPendingMarkupsSync() && navigator.onLine !== false) {
        if (markupsSyncTimer) { clearTimeout(markupsSyncTimer); markupsSyncTimer = null; }
        syncMarkupsNow();
      }
    });
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', () => {
      if (hasPendingMarkupsSync() && navigator.onLine !== false) {
        if (markupsSyncTimer) { clearTimeout(markupsSyncTimer); markupsSyncTimer = null; }
        syncMarkupsNow();
      }
    });
  }

  /* ================= Modo Cópia / Rascunho Isolado (100% Local) ================= */
  function loadCopiesLocal() {
    try {
      const raw = localStorage.getItem(COPIES_STORE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      copySessionsMap = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      copySessionsMap = {};
    }
  }

  function saveCopiesLocal() {
    try {
      localStorage.setItem(COPIES_STORE_KEY, JSON.stringify(copySessionsMap));
    } catch (e) {
      console.warn('ProjetosVistas: falha ao salvar cópias de marcação localmente', e);
      if (typeof toast === 'function') toast('Aviso: espaço local quase cheio para salvar cópias.', true);
    }
  }

  function openCopyPdfDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const req = indexedDB.open(COPY_PDF_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(COPY_PDF_STORE)) {
          db.createObjectStore(COPY_PDF_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveCopyPdfToIdb(rec) {
    try {
      const db = await openCopyPdfDb();
      if (!db) return;
      await new Promise((resolve, reject) => {
        const tx = db.transaction(COPY_PDF_STORE, 'readwrite');
        tx.objectStore(COPY_PDF_STORE).put(rec);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      console.warn('ProjetosVistas: erro ao gravar PDF de cópia no IndexedDB:', e);
    }
  }

  async function loadCopyPdfFromIdb(blobId) {
    try {
      const db = await openCopyPdfDb();
      if (!db) return null;
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(COPY_PDF_STORE, 'readonly');
        const req = tx.objectStore(COPY_PDF_STORE).get(blobId);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn('ProjetosVistas: erro ao ler PDF de cópia no IndexedDB:', e);
      return null;
    }
  }

  async function deleteCopyPdfFromIdb(blobId) {
    if (!blobId) return;
    try {
      const db = await openCopyPdfDb();
      if (!db) return;
      await new Promise((resolve, reject) => {
        const tx = db.transaction(COPY_PDF_STORE, 'readwrite');
        tx.objectStore(COPY_PDF_STORE).delete(blobId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      console.warn('ProjetosVistas: erro ao remover PDF de cópia no IndexedDB:', e);
    }
  }

  function isCopyMode() {
    return Boolean(activeCopyId && copySessionsMap[activeCopyId]);
  }

  function getActiveCopy() {
    return activeCopyId ? (copySessionsMap[activeCopyId] || null) : null;
  }

  function getActiveMarkupsStore() {
    const c = getActiveCopy();
    if (c) {
      if (!c.markups || typeof c.markups !== 'object') c.markups = {};
      return c.markups;
    }
    return markupsMap;
  }

  function persistActiveMarkups() {
    const c = getActiveCopy();
    if (c) {
      c.updatedAt = new Date().toISOString();
      saveCopiesLocal();
      updateCopyBtnBadge();
    } else {
      scheduleMarkupsSync();
    }
  }

  function getCurrentPranchaObj() {
    if (isCopyMode() && activeCopyDoc) return activeCopyDoc;
    return getActiveSheetList().find(p => String(p.id) === String(activePranchaId)) || null;
  }

  function getCopyTagKey(tag) {
    const raw = String(tag || '').trim();
    if (!raw) return '';
    return normalizeTag(raw);
  }

  function findCopyTagRecord(tag) {
    const c = getActiveCopy();
    if (!c || !c.tagStatuses) return null;
    const k1 = getCopyTagKey(tag);
    if (k1 && c.tagStatuses[k1]) return c.tagStatuses[k1];
    const stripped = normalizeTag(stripTagInstanceSuffix(tag));
    if (stripped && c.tagStatuses[stripped]) return c.tagStatuses[stripped];
    return null;
  }

  function applyCopyTagStatus(tag, newStatus) {
    const c = getActiveCopy();
    if (!c) return;
    const isPrevInstalled = newStatus === 'installed-prev';
    const isTodayInstalled = newStatus === 'installed-today';
    const isTodayReceived = newStatus === 'received-today';
    const isPrevReceived = newStatus === 'received';
    const dbStatus = (isPrevInstalled || isTodayInstalled)
      ? 'installed'
      : (isTodayReceived || isPrevReceived)
        ? 'received'
        : newStatus;
    const targetDate = (isPrevInstalled || isPrevReceived) ? yesterdayLocalStr() : todayLocalStr();
    const now = new Date().toISOString();

    if (!isAnySupportMode() && isValveTagCode(tag)) {
      if (!c.markups || typeof c.markups !== 'object') c.markups = {};
      const normTag = normalizeTag(tag);
      const vKey = getValveMarkupKey(tag);
      const existingRec = findValveStatusRecord(tag) || c.markups[vKey] || null;
      // Remove duplicatas antigas (ex.: cmk_... clonadas de valve-status) para a mesma válvula nesta página
      for (const [mkId, mk] of Object.entries(c.markups)) {
        if (mkId === vKey || !mk || mk.kind !== 'valve-status') continue;
        if ((!mk.pageNum || mk.pageNum === pranchaPageNum) && normalizeTag(mk.tag) === normTag) {
          delete c.markups[mkId];
        }
      }
      c.markups[vKey] = {
        id: vKey,
        kind: 'valve-status',
        pranchaKey: getActivePranchaKey(),
        pageNum: pranchaPageNum,
        tag: String(tag).trim(),
        status: dbStatus,
        statusDate: (dbStatus === 'installed' || dbStatus === 'received') ? targetDate : '',
        installedDate: dbStatus === 'installed' ? targetDate : '',
        receivedDate: dbStatus === 'received' ? targetDate : (dbStatus === 'installed' ? (existingRec?.receivedDate || targetDate) : ''),
        pranchaObs: existingRec?.pranchaObs || '',
        updatedAt: now,
        updatedBy: window.currentUser?.name || 'Cópia Local'
      };
      c.updatedAt = now;
      saveCopiesLocal();
      updateCopyBtnBadge();
      renderCopyBanner();
      refreshSpoolVisuals();
      return;
    }

    if (!c.tagStatuses || typeof c.tagStatuses !== 'object') c.tagStatuses = {};
    const key = getCopyTagKey(tag);
    if (!key) return;
    const prev = c.tagStatuses[key] || {};
    c.tagStatuses[key] = {
      tag: String(tag).trim(),
      status: dbStatus,
      statusDate: (dbStatus === 'installed' || dbStatus === 'received') ? targetDate : '',
      installedDate: dbStatus === 'installed' ? targetDate : '',
      receivedDate: dbStatus === 'received' ? targetDate : (dbStatus === 'installed' ? (prev.receivedDate || targetDate) : ''),
      notes: prev.notes || '',
      pranchaObs: prev.pranchaObs || '',
      updatedAt: now,
      updatedBy: window.currentUser?.name || 'Cópia Local'
    };
    c.updatedAt = now;
    saveCopiesLocal();
    updateCopyBtnBadge();
    renderCopyBanner();
    refreshSpoolVisuals();
  }

  function countCopyItems(c) {
    if (!c) return { tags: 0, markups: 0 };
    const tags = Object.values(c.tagStatuses || {}).filter(t => t && ((t.status && t.status !== 'not-started') || String(t.pranchaObs || '').trim())).length;
    const markups = Object.values(c.markups || {}).filter(m => m && !m.deleted && (m.kind === 'pipe' || m.kind === 'region' || m.kind === 'text' || (m.kind === 'valve-status' && m.status && m.status !== 'not-started'))).length;
    return { tags, markups };
  }

  function updateCopyBtnBadge() {
    const count = Object.keys(copySessionsMap || {}).length;
    const btn = $('pvBtnCopyMode');
    if (btn) {
      const active = isCopyMode();
      btn.classList.toggle('on', active);
      btn.classList.toggle('is-copy-active', active);
      btn.textContent = active
        ? `📋 Em Cópia (${count})`
        : (count ? `📋 Cópia / Rascunho (${count})` : '📋 Cópia / Rascunho');
    }
    const emptyBtn = $('pvOpenCopyFromEmpty');
    if (emptyBtn) {
      emptyBtn.textContent = count ? `📋 Modo Cópia (${count})` : '📋 Marcar PDF em Cópia';
    }
  }

  function renderCopyBanner() {
    const banner = $('pvCopyBanner');
    const shell = $('pvShell');
    const copy = getActiveCopy();
    if (shell) shell.classList.toggle('is-copy-mode', Boolean(copy));
    updateCopyBtnBadge();
    if (!banner) return;
    if (!copy) {
      banner.hidden = true;
      banner.innerHTML = '';
      // Reexibe botão de importar TAGs na barra lateral quando sair da cópia
      if ($('pvBtnImportAll')) $('pvBtnImportAll').hidden = false;
      return;
    }
    if ($('pvBtnImportAll')) $('pvBtnImportAll').hidden = true;
    const counts = countCopyItems(copy);
    const isUpload = copy.sourceType === 'upload';
    const pageNavHtml = pranchaNumPages > 1
      ? `<div class="pv-copy-page-nav">
          <button type="button" class="pv-btn small" id="pvCopyPrevPg" ${pranchaPageNum <= 1 ? 'disabled' : ''}>◀</button>
          <span>Pág. ${pranchaPageNum}/${pranchaNumPages}</span>
          <button type="button" class="pv-btn small" id="pvCopyNextPg" ${pranchaPageNum >= pranchaNumPages ? 'disabled' : ''}>▶</button>
        </div>`
      : '';
    const modeSwitchHtml = isUpload
      ? `<button type="button" class="pv-btn small" id="pvCopyToggleKind" title="Alternar detecção e ferramentas entre Tubos/Válvulas e Suportes">${isSupportMode() ? '🔩 Modo: Suportes (trocar p/ Tubos)' : '📐 Modo: Tubos/Válvulas (trocar p/ Suportes)'}</button>`
      : '';

    banner.hidden = false;
    banner.innerHTML = `
      <div class="pv-copy-banner-left">
        <span class="pv-copy-pill">📋 MODO CÓPIA ISOLADA</span>
        <strong class="pv-copy-name" title="${escHtml(copy.name)}">${escHtml(copy.name)}</strong>
        <span class="pv-copy-meta">${isUpload ? '📄 PDF Avulso' : `${escHtml(copy.dhCode || '')} · ${escHtml(copy.pranchaCode || '')}`} · ${counts.tags} TAG(s) · ${counts.markups} marcação(ões) — <em>não altera o projeto oficial</em></span>
      </div>
      <div class="pv-copy-banner-actions">
        ${pageNavHtml}
        ${modeSwitchHtml}
        <button type="button" class="pv-btn small" id="pvCopyRenameBtn" title="Renomear esta cópia">✏️ Renomear</button>
        <button type="button" class="pv-btn small" id="pvCopyManageBtn" title="Abrir lista de cópias ou criar nova">📂 Cópias</button>
        <button type="button" class="pv-btn small primary" id="pvCopyExitBtn" title="Sair do Modo Cópia e voltar à marcação oficial">✕ Sair da Cópia</button>
      </div>
    `;

    if ($('pvCopyRenameBtn')) $('pvCopyRenameBtn').onclick = () => renameCopySession(copy.id);
    if ($('pvCopyManageBtn')) $('pvCopyManageBtn').onclick = () => openCopyModeModal();
    if ($('pvCopyExitBtn')) $('pvCopyExitBtn').onclick = () => exitCopyMode();
    if ($('pvCopyPrevPg')) {
      $('pvCopyPrevPg').onclick = async () => {
        if (pranchaPageNum > 1) {
          pranchaPageNum--;
          copy.pageNum = pranchaPageNum;
          saveCopiesLocal();
          await renderPranchaPage(getCurrentPranchaObj(), ++pranchaRenderToken);
          renderCopyBanner();
        }
      };
    }
    if ($('pvCopyNextPg')) {
      $('pvCopyNextPg').onclick = async () => {
        if (pranchaPageNum < pranchaNumPages) {
          pranchaPageNum++;
          copy.pageNum = pranchaPageNum;
          saveCopiesLocal();
          await renderPranchaPage(getCurrentPranchaObj(), ++pranchaRenderToken);
          renderCopyBanner();
        }
      };
    }
    if ($('pvCopyToggleKind')) {
      $('pvCopyToggleKind').onclick = async () => {
        copy.sheetMode = copy.sheetMode === 'suportes' ? 'pranchas' : 'suportes';
        copy.updatedAt = new Date().toISOString();
        saveCopiesLocal();
        await openCopySession(copy.id);
      };
    }
  }

  async function createProjectCopySession({ name = '', cloneCurrent = false, targetSheetMode = null, targetPranchaId = null } = {}) {
    const chosenMode = targetSheetMode === 'suportes'
      ? 'suportes'
      : (targetSheetMode === 'pranchas' ? 'pranchas' : (isSupportMode() ? 'suportes' : 'pranchas'));
    const candidateList = chosenMode === 'suportes' ? getSuportesList() : getPranchasList();
    const curPrancha = targetPranchaId
      ? candidateList.find(p => String(p.id) === String(targetPranchaId))
      : getActiveSheetList().find(p => String(p.id) === String(activePranchaId));
    if (!curPrancha) {
      if (typeof toast === 'function') toast('Escolha uma prancha do sistema ou clique em "Abrir PDF Avulso".', true);
      return null;
    }
    const now = new Date().toISOString();
    const id = 'copy_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const defaultName = (cloneCurrent ? 'Cópia ' : 'Rascunho ') + (curPrancha.code || 'Prancha') + ' · ' + new Date().toLocaleDateString('pt-BR');
    const finalName = String(name || '').trim() || defaultName;
    const chUnit = (!targetPranchaId || String(targetPranchaId) === String(activePranchaId)) ? getActiveChillerUnit() : null;

    const tagStatuses = {};
    const markups = {};

    if (cloneCurrent) {
      // Snapshot dos status atuais de todas as TAGs/Suportes/Válvulas visíveis nesta prancha
      const wasCopy = activeCopyId;
      activeCopyId = null; // garante leitura da marcação oficial ao clonar
      try {
        for (const t of pranchaTags) {
          if (isValveTagCode(t.tag)) {
            const vm = findValveStatusRecord(t.tag);
            if (vm && !vm.deleted) {
              const vKey = `valve::${activeDhId || 'dh-04'}::${curPrancha.id || 'none'}::${normalizeTag(t.tag)}`;
              const clonedValve = JSON.parse(JSON.stringify(vm));
              clonedValve.id = vKey;
              clonedValve.pageNum = pranchaPageNum;
              markups[vKey] = clonedValve;
            }
          } else {
            const sp = findSpoolByTag(t.tag);
            if (sp && sp.status && sp.status !== 'not-started') {
              const k = getCopyTagKey(t.tag);
              tagStatuses[k] = {
                tag: String(t.tag).trim(),
                status: sp.status,
                statusDate: sp.statusDate || '',
                installedDate: sp.installedDate || '',
                receivedDate: sp.receivedDate || '',
                notes: sp.notes || '',
                pranchaObs: sp.pranchaObs || '',
                updatedAt: sp.updatedAt || now
              };
            }
          }
        }
        // Snapshot de todas as marcações 2D (tubos, regiões/cavaletes, textos), sem duplicar valve-status
        const curMarkups = Object.values(markupsMap).filter(m => isMarkupOnActivePrancha(m) && m.kind !== 'valve-status');
        for (const m of curMarkups) {
          const cloneObj = JSON.parse(JSON.stringify(m));
          const newMkId = 'cmk_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
          cloneObj.id = newMkId;
          cloneObj.pageNum = pranchaPageNum;
          markups[newMkId] = cloneObj;
        }
      } finally {
        activeCopyId = wasCopy;
      }
    }

    const session = {
      id,
      name: finalName,
      createdAt: now,
      updatedAt: now,
      sourceType: 'project',
      dhId: activeDhId,
      dhCode: getActiveDhCode(),
      sheetMode: chosenMode,
      pranchaId: curPrancha.id,
      pranchaCode: curPrancha.code || curPrancha.title || 'Prancha',
      pranchaTitle: curPrancha.title || curPrancha.code || 'Prancha',
      pranchaArea: curPrancha.area || '',
      pranchaPavimento: curPrancha.pavimento || '',
      chillerUnitId: chUnit ? chUnit.id : null,
      pageNum: pranchaPageNum || 1,
      pdfBlobId: null,
      tagStatuses,
      markups
    };

    copySessionsMap[id] = session;
    saveCopiesLocal();
    await openCopySession(id);
    if (typeof toast === 'function') {
      toast(cloneCurrent
        ? `📋 Cópia "${finalName}" criada com a marcação atual! Pode editar livremente sem afetar o oficial.`
        : `📋 Cópia em branco "${finalName}" pronta para marcar! O projeto oficial permanece intacto.`);
    }
    return session;
  }

  async function createUploadCopySession(file, { name = '', sheetMode = 'pranchas' } = {}) {
    if (!file) return null;
    setBusy(`Preparando cópia isolada de "${file.name}"…`);
    try {
      const arrayBuffer = await file.arrayBuffer();
      const now = new Date().toISOString();
      const id = 'copy_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      const blobId = 'copypdf_' + id;
      const baseCode = String(file.name || 'Projeto.pdf').replace(/\.pdf$/i, '').trim();
      const finalName = String(name || '').trim() || `Cópia ${baseCode}`;

      await saveCopyPdfToIdb({
        id: blobId,
        fileName: file.name,
        arrayBuffer,
        savedAt: now
      });

      const session = {
        id,
        name: finalName,
        createdAt: now,
        updatedAt: now,
        sourceType: 'upload',
        dhId: activeDhId,
        dhCode: 'PDF Avulso',
        sheetMode: sheetMode === 'suportes' ? 'suportes' : 'pranchas',
        pranchaId: blobId,
        pranchaCode: baseCode,
        pranchaTitle: baseCode,
        pranchaArea: sheetMode === 'suportes' ? 'Suportes (Cópia Avulsa)' : 'Tubulação / Válvulas (Cópia Avulsa)',
        pranchaPavimento: 'Cópia',
        chillerUnitId: null,
        pageNum: 1,
        pdfBlobId: blobId,
        tagStatuses: {},
        markups: {}
      };

      copySessionsMap[id] = session;
      saveCopiesLocal();
      setBusy('');
      await openCopySession(id);
      if (typeof toast === 'function') {
        toast(`📄 PDF avulso "${finalName}" aberto em Modo Cópia! Nada foi enviado ao projeto oficial.`);
      }
      return session;
    } catch (e) {
      setBusy('');
      console.error('ProjetosVistas: erro ao abrir PDF avulso em cópia', e);
      if (typeof toast === 'function') toast('Não foi possível abrir este PDF em Modo Cópia.', true);
      return null;
    }
  }

  async function openCopySession(copyId) {
    const copy = copySessionsMap[copyId];
    if (!copy) return;

    if (!isCopyMode()) {
      copyReturnContext = {
        dhId: activeDhId,
        mode: activeMode,
        pranchaId: activePranchaId,
        chillerUnitId: activeChillerUnitId
      };
    }

    activeCopyId = copy.id;
    activeCopyDoc = null;

    const targetMode = copy.sheetMode === 'suportes' ? 'suportes' : 'pranchas';
    const modeChanged = activeMode !== targetMode;
    activeMode = targetMode;

    if (copy.sourceType === 'project') {
      if (copy.dhId && copy.dhId !== activeDhId) {
        activeDhId = copy.dhId;
        await ensureManifest(activeDhId);
        if ($('pvDhSelect')) $('pvDhSelect').value = activeDhId;
      }
      if (copy.chillerUnitId) {
        activeChillerUnitId = copy.chillerUnitId;
      }
      if (modeChanged || !$('pvViewport')) {
        renderShellBody(true);
      }
      const list = getActiveSheetList();
      const targetPr = list.find(p => String(p.id) === String(copy.pranchaId))
        || list.find(p => String(p.code) === String(copy.pranchaCode));
      if (!targetPr) {
        activeCopyId = null;
        if (typeof toast === 'function') toast('A prancha original desta cópia não foi encontrada neste DH.', true);
        renderCopyBanner();
        return;
      }
      await loadPrancha(targetPr.id);
      renderCopyBanner();
      renderPranchaSidebarList();
      return;
    }

    // PDF avulso salvo localmente no IndexedDB de cópias
    const pdfRec = await loadCopyPdfFromIdb(copy.pdfBlobId);
    if (!pdfRec || !pdfRec.arrayBuffer) {
      activeCopyId = null;
      if (typeof toast === 'function') toast('Arquivo PDF desta cópia avulsa não encontrado neste aparelho.', true);
      renderCopyBanner();
      return;
    }

    activeCopyDoc = {
      id: copy.pdfBlobId,
      code: copy.pranchaCode || copy.name,
      title: copy.pranchaTitle || copy.name,
      area: copy.pranchaArea || 'Cópia Avulsa',
      pavimento: copy.pranchaPavimento || 'Cópia',
      kind: targetMode === 'suportes' ? 'suporte' : 'prancha',
      arrayBuffer: pdfRec.arrayBuffer,
      isCopyStandalone: true
    };

    if (modeChanged || !$('pvViewport')) {
      renderShellBody(true);
    }
    await loadPrancha(activeCopyDoc.id, null, { overrideDoc: activeCopyDoc, initialPage: copy.pageNum || 1 });
    renderCopyBanner();
    renderPranchaSidebarList();
  }

  async function exitCopyMode({ silent = false, skipReload = false } = {}) {
    if (!isCopyMode()) return;
    const wasUpload = Boolean(activeCopyDoc);
    const ret = copyReturnContext;
    activeCopyId = null;
    activeCopyDoc = null;
    copyReturnContext = null;

    renderCopyBanner();
    if (!silent && typeof toast === 'function') {
      toast('✅ Saiu do Modo Cópia. Você voltou à marcação oficial (sua cópia ficou salva localmente).');
    }

    if (skipReload) return;

    if (wasUpload && ret) {
      activeDhId = ret.dhId || activeDhId;
      activeMode = (ret.mode === 'suportes' || ret.mode === 'pranchas') ? ret.mode : 'pranchas';
      if ($('pvDhSelect')) $('pvDhSelect').value = activeDhId;
      await ensureManifest(activeDhId);
      renderShellBody(true);
      const list = getActiveSheetList();
      if (list.length) {
        const targetId = list.some(p => p.id === ret.pranchaId) ? ret.pranchaId : list[0].id;
        await loadPrancha(targetId);
      } else {
        renderPranchaSidebarList();
        renderEmptyPranchaState();
      }
      return;
    }

    renderPranchaSidebarList();
    refreshSpoolVisuals();
  }

  function renameCopySession(copyId) {
    const c = copySessionsMap[copyId];
    if (!c) return;
    const novo = prompt('Novo nome para esta cópia de marcação:', c.name || '');
    if (novo === null) return;
    const trimmed = novo.trim();
    if (!trimmed) return;
    c.name = trimmed;
    c.updatedAt = new Date().toISOString();
    saveCopiesLocal();
    if (activeCopyId === copyId) renderCopyBanner();
    const modal = $('pvCopyModal');
    if (modal && !modal.hidden) openCopyModeModal();
    if (typeof toast === 'function') toast(`Cópia renomeada para "${trimmed}".`);
  }

  async function deleteCopySession(copyId) {
    const c = copySessionsMap[copyId];
    if (!c) return;
    if (!confirm(`Excluir a cópia "${c.name}"?\n\nIsso apaga apenas esta cópia local. A marcação oficial do projeto não é afetada.`)) return;
    const wasActive = activeCopyId === copyId;
    const blobId = c.pdfBlobId;
    delete copySessionsMap[copyId];
    saveCopiesLocal();
    if (blobId) await deleteCopyPdfFromIdb(blobId);
    if (wasActive) {
      await exitCopyMode({ silent: true });
    }
    updateCopyBtnBadge();
    const modal = $('pvCopyModal');
    if (modal && !modal.hidden) openCopyModeModal();
    if (typeof toast === 'function') toast(`Cópia "${c.name}" excluída.`);
  }

  async function duplicateCopySession(copyId) {
    const src = copySessionsMap[copyId];
    if (!src) return;
    const now = new Date().toISOString();
    const newId = 'copy_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const clone = JSON.parse(JSON.stringify(src));
    clone.id = newId;
    clone.name = `${src.name} (cópia)`;
    clone.createdAt = now;
    clone.updatedAt = now;
    if (src.sourceType === 'upload' && src.pdfBlobId) {
      const pdfRec = await loadCopyPdfFromIdb(src.pdfBlobId);
      if (pdfRec && pdfRec.arrayBuffer) {
        const newBlobId = 'copypdf_' + newId;
        await saveCopyPdfToIdb({
          id: newBlobId,
          fileName: pdfRec.fileName,
          arrayBuffer: pdfRec.arrayBuffer.slice(0),
          savedAt: now
        });
        clone.pdfBlobId = newBlobId;
        clone.pranchaId = newBlobId;
      }
    }
    copySessionsMap[newId] = clone;
    saveCopiesLocal();
    updateCopyBtnBadge();
    openCopyModeModal();
    if (typeof toast === 'function') toast(`Cópia duplicada: "${clone.name}".`);
  }

  function openCopyModeModal() {
    let overlay = $('pvCopyModal');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'pvCopyModal';
      overlay.className = 'pv-pdfs-modal';
      $('pvShell')?.appendChild(overlay);
    }

    const curPrancha = !activeCopyDoc ? getActiveSheetList().find(p => String(p.id) === String(activePranchaId)) : null;
    const allPipeSheets = getPranchasList();
    const allSupSheets = getSuportesList();
    const hasAnySystemSheet = allPipeSheets.length > 0 || allSupSheets.length > 0;
    const currentBlankVal = curPrancha ? `${isSupportMode() ? 'suportes' : 'pranchas'}::${curPrancha.id}` : '';
    const blankSelectOptionsHtml = [
      allPipeSheets.length
        ? `<optgroup label="📐 Tubulação / Válvulas (${getActiveDhCode()})">${allPipeSheets.map(p => {
          const val = `pranchas::${p.id}`;
          const lbl = `${p.code || p.title || 'Prancha'}${p.area ? ` — ${p.area}` : ''}`;
          return `<option value="${escHtml(val)}" ${val === currentBlankVal ? 'selected' : ''}>${escHtml(lbl)}</option>`;
        }).join('')}</optgroup>`
        : '',
      allSupSheets.length
        ? `<optgroup label="🔩 Suportes (${getActiveDhCode()})">${allSupSheets.map(p => {
          const val = `suportes::${p.id}`;
          const lbl = `${p.code || p.title || 'Prancha Suportes'}${p.area ? ` — ${p.area}` : ''}`;
          return `<option value="${escHtml(val)}" ${val === currentBlankVal ? 'selected' : ''}>${escHtml(lbl)}</option>`;
        }).join('')}</optgroup>`
        : ''
    ].filter(Boolean).join('');
    const copies = Object.values(copySessionsMap || {}).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    const curSheetLabel = curPrancha ? `${getActiveDhCode()} · ${curPrancha.code}` : 'Nenhuma prancha aberta';

    const rowsHtml = copies.length
      ? copies.map(c => {
        const counts = countCopyItems(c);
        const isCurrent = activeCopyId === c.id;
        const dtStr = c.updatedAt ? new Date(c.updatedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
        const originBadge = c.sourceType === 'upload' ? '📄 PDF Avulso' : `${escHtml(c.dhCode || '')} · ${escHtml(c.pranchaCode || '')}`;
        const kindBadge = c.sheetMode === 'suportes' ? '🔩 Suportes' : '📐 Tubos / Válvulas';
        return `
          <div class="pv-pdf-row ${isCurrent ? 'is-copy-current' : ''}" data-copy-id="${escHtml(c.id)}">
            <div class="pv-pdf-info">
              <strong>${isCurrent ? '🟢 ' : '📋 '}${escHtml(c.name)}</strong>
              <small>${originBadge} · ${kindBadge} · ${counts.tags} TAG(s) · ${counts.markups} marcação(ões) · ${escHtml(dtStr)}</small>
            </div>
            <button type="button" class="pv-btn small primary" data-copy-open="${escHtml(c.id)}">${isCurrent ? 'Continuar' : 'Abrir'}</button>
            <button type="button" class="pv-btn small" data-copy-ren="${escHtml(c.id)}" title="Renomear cópia">✏️</button>
            <button type="button" class="pv-btn small" data-copy-dup="${escHtml(c.id)}" title="Duplicar cópia">📑</button>
            <button type="button" class="pv-btn small" data-copy-del="${escHtml(c.id)}" style="color:#b91c1c;border-color:#fca5a5;" title="Excluir cópia">🗑️</button>
          </div>
        `;
      }).join('')
      : `<p class="pv-empty-note" style="padding:20px 8px;">Nenhuma cópia salva ainda. Crie uma cópia da prancha atual ou abra qualquer PDF avulso acima para marcar livremente!</p>`;

    overlay.innerHTML = `
      <div class="pv-pdfs-box pv-copy-modal-box">
        <div class="pv-card-head" style="margin-bottom:12px;">
          <div>
            <h3 style="margin:0;font-size:15.5px;">📋 Modo Cópia / Rascunho Isolado</h3>
            <small style="color:#64748b;">Use todas as ferramentas (tubos, suportes, válvulas, cavaletes, filtros e download PNG/PDF/Relatório) sem mexer na marcação oficial.</small>
          </div>
          <button type="button" class="pv-card-x" id="pvCopyModalClose" aria-label="Fechar">×</button>
        </div>

        <div class="pv-copy-create-panel">
          <div class="pv-copy-name-row">
            <label for="pvCopyNewName">Nome da nova cópia (opcional):</label>
            <input type="text" id="pvCopyNewName" class="pv-copy-input" placeholder="Ex.: Estudo Avanço Semana 12, Envio Cliente, Revisão Campo..." />
          </div>

          <div class="pv-copy-cards">
            <div class="pv-copy-card">
              <div class="pv-copy-card-title">✨ Nova Cópia em Branco</div>
              <p>Escolha qualquer prancha do sistema para abrir <b>zerada</b>, sem marcações oficiais, e riscar/escrever livremente.</p>
              ${hasAnySystemSheet ? `<select id="pvCopyBlankSheetSelect" class="pv-copy-select" title="Escolha qual prancha do sistema abrir zerada">${blankSelectOptionsHtml}</select>` : ''}
              <button type="button" class="pv-btn primary" id="pvCopyStartBlank" ${!hasAnySystemSheet ? 'disabled' : ''}>Criar em Branco</button>
            </div>

            <div class="pv-copy-card">
              <div class="pv-copy-card-title">📋 Clonar Marcação Atual</div>
              <p>Copia a pintura atual (TAGs, tubos, válvulas e cavaletes) de <b>${escHtml(curSheetLabel)}</b> para editar por cima.</p>
              <button type="button" class="pv-btn primary" id="pvCopyStartClone" ${!curPrancha ? 'disabled' : ''}>Clonar Atual</button>
            </div>

            <div class="pv-copy-card">
              <div class="pv-copy-card-title">📄 Qualquer PDF Avulso</div>
              <p>Carregue qualquer PDF do computador/celular só para marcar e baixar — sem adicionar ao projeto oficial.</p>
              <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:auto;">
                <select id="pvCopyUploadMode" class="pv-pdf-kind-sel" title="Tipo de detecção de TAGs para este PDF">
                  <option value="pranchas">📐 Tubos / Válvulas</option>
                  <option value="suportes">🔩 Suportes</option>
                </select>
                <button type="button" class="pv-btn primary" id="pvCopyPickPdf">Escolher PDF…</button>
                <input type="file" id="pvCopyPdfInput" accept=".pdf" hidden />
              </div>
            </div>
          </div>
        </div>

        <div class="pv-copy-list-head">
          <strong>📂 Minhas Cópias Salvas neste Aparelho (${copies.length})</strong>
          ${isCopyMode() ? `<button type="button" class="pv-btn small" id="pvCopyModalExitBtn" style="color:#b45309;border-color:#fcd34d;">✕ Sair da Cópia Atual</button>` : ''}
        </div>
        <div class="pv-pdfs-list">${rowsHtml}</div>
      </div>
    `;
    overlay.hidden = false;

    const closeModal = () => { overlay.hidden = true; };
    if ($('pvCopyModalClose')) $('pvCopyModalClose').onclick = closeModal;
    overlay.onclick = e => { if (e.target === overlay) closeModal(); };

    const getNameVal = () => String($('pvCopyNewName')?.value || '').trim();

    if ($('pvCopyStartBlank')) {
      $('pvCopyStartBlank').onclick = async () => {
        const nm = getNameVal();
        const selVal = String($('pvCopyBlankSheetSelect')?.value || '');
        const sepIdx = selVal.indexOf('::');
        const targetSheetMode = sepIdx > 0 ? selVal.slice(0, sepIdx) : null;
        const targetPranchaId = sepIdx > 0 ? selVal.slice(sepIdx + 2) : null;
        closeModal();
        await createProjectCopySession({ name: nm, cloneCurrent: false, targetSheetMode, targetPranchaId });
      };
    }
    if ($('pvCopyStartClone')) {
      $('pvCopyStartClone').onclick = async () => {
        const nm = getNameVal();
        closeModal();
        await createProjectCopySession({ name: nm, cloneCurrent: true });
      };
    }
    if ($('pvCopyPickPdf')) {
      $('pvCopyPickPdf').onclick = () => $('pvCopyPdfInput')?.click();
    }
    if ($('pvCopyPdfInput')) {
      $('pvCopyPdfInput').onchange = async e => {
        const f = e.target.files?.[0];
        const nm = getNameVal();
        const sm = $('pvCopyUploadMode')?.value || 'pranchas';
        e.target.value = '';
        if (f) {
          closeModal();
          await createUploadCopySession(f, { name: nm, sheetMode: sm });
        }
      };
    }
    if ($('pvCopyModalExitBtn')) {
      $('pvCopyModalExitBtn').onclick = async () => {
        closeModal();
        await exitCopyMode();
      };
    }

    overlay.querySelectorAll('[data-copy-open]').forEach(btn => {
      btn.onclick = async () => {
        const cid = btn.dataset.copyOpen;
        closeModal();
        await openCopySession(cid);
      };
    });
    overlay.querySelectorAll('[data-copy-ren]').forEach(btn => {
      btn.onclick = () => renameCopySession(btn.dataset.copyRen);
    });
    overlay.querySelectorAll('[data-copy-dup]').forEach(btn => {
      btn.onclick = () => duplicateCopySession(btn.dataset.copyDup);
    });
    overlay.querySelectorAll('[data-copy-del]').forEach(btn => {
      btn.onclick = () => deleteCopySession(btn.dataset.copyDel);
    });
  }

  /* ================= Modo Chiller (Prancha Típica 14x + Pins na Planta Geral) ================= */
  function buildDefaultChillerUnits(sulCount = 7, norteCount = 7) {
    const units = [];
    for (let i = 1; i <= sulCount; i++) {
      const p = String(i).padStart(2, '0');
      units.push({ id: `CH-S${p}`, label: `Chiller Sul ${p}`, short: `S${p}`, side: 'Sul', num: i });
    }
    for (let i = 1; i <= norteCount; i++) {
      const p = String(i).padStart(2, '0');
      units.push({ id: `CH-N${p}`, label: `Chiller Norte ${p}`, short: `N${p}`, side: 'Norte', num: i });
    }
    return units;
  }

  function buildDefaultChillerPins(units = buildDefaultChillerUnits(), topSide = 'Norte') {
    const pins = {};
    const topUnits = units.filter(u => u.side === topSide);
    const botUnits = units.filter(u => u.side !== topSide);
    const placeRow = (arr, yPct) => {
      const n = Math.max(1, arr.length);
      const xStart = 0.175;
      const xEnd = 0.59;
      arr.forEach((u, idx) => {
        const xPct = n === 1 ? (xStart + xEnd) / 2 : xStart + ((xEnd - xStart) * idx) / (n - 1);
        pins[u.id] = { xPct: Number(xPct.toFixed(4)), yPct };
      });
    };
    placeRow(topUnits, 0.44);
    placeRow(botUnits, 0.81);
    return pins;
  }

  function loadChillerConfigLocal() {
    try {
      const raw = localStorage.getItem(CHILLER_STORE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      chillerConfigMap = parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      chillerConfigMap = {};
    }
  }

  function saveChillerConfigLocal() {
    try {
      localStorage.setItem(CHILLER_STORE_KEY, JSON.stringify(chillerConfigMap));
    } catch (e) {
      console.warn('ProjetosVistas: falha ao salvar config de Chillers localmente', e);
    }
  }

  function mergeChillerConfigs(localObj, remoteObj) {
    const merged = Object.assign({}, remoteObj || {});
    Object.entries(localObj || {}).forEach(([k, v]) => {
      if (!v) return;
      const r = merged[k];
      if (!r || String(v.updatedAt || '') >= String(r.updatedAt || '')) {
        merged[k] = v;
      }
    });
    return merged;
  }

  function hasPendingChillerSync() {
    try { return localStorage.getItem(CHILLER_PENDING_SYNC_KEY) === '1'; } catch (_) { return false; }
  }

  function setPendingChillerSync(pending) {
    try {
      if (pending) localStorage.setItem(CHILLER_PENDING_SYNC_KEY, '1');
      else localStorage.removeItem(CHILLER_PENDING_SYNC_KEY);
    } catch (_) { }
    try { window.ObraflowOfflineSync?.refresh?.(); } catch (_) { }
  }

  async function pullChillerConfigRemote() {
    if (typeof supabaseRestRequest !== 'function' || navigator.onLine === false) return;
    if (hasPendingChillerSync()) {
      await syncChillerConfigNow();
      return;
    }
    try {
      const rows = await supabaseRestRequest(`app_metadata?key=eq.${CHILLER_META_KEY}&select=value`, {
        method: 'GET',
        queueOffline: false,
        flushPending: false,
        timeoutMs: 12000
      });
      const remoteVal = Array.isArray(rows) && rows[0]?.value?.configs ? rows[0].value.configs : null;
      if (remoteVal && typeof remoteVal === 'object') {
        chillerConfigMap = mergeChillerConfigs(chillerConfigMap, remoteVal);
        saveChillerConfigLocal();
        chillerLoadedRemote = true;
        autoEnsureAllChillerSpools(activeDhId, { silent: false });
        renderChillerBar();
        renderChillerGeneralPins();
      }
    } catch (e) {
      console.warn('ProjetosVistas: aviso ao buscar config de Chillers remota:', e);
    }
  }

  async function syncChillerConfigNow() {
    if (chillerSyncInFlight) return chillerSyncInFlight;
    if (typeof supabaseRestRequest !== 'function' || navigator.onLine === false) return false;
    chillerSyncInFlight = (async () => {
      try {
        const rows = await supabaseRestRequest(`app_metadata?key=eq.${CHILLER_META_KEY}&select=value`, {
          method: 'GET',
          queueOffline: false,
          flushPending: false,
          timeoutMs: 12000
        });
        const remoteVal = Array.isArray(rows) && rows[0]?.value?.configs ? rows[0].value.configs : {};
        chillerConfigMap = mergeChillerConfigs(chillerConfigMap, remoteVal);
        saveChillerConfigLocal();
        await supabaseRestRequest('app_metadata?on_conflict=key', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify({
            key: CHILLER_META_KEY,
            value: {
              version: 1,
              updatedAt: new Date().toISOString(),
              updatedBy: window.currentUser?.name || 'Operador',
              configs: chillerConfigMap
            }
          }),
          queueOffline: false,
          timeoutMs: 15000
        });
        chillerLoadedRemote = true;
        setPendingChillerSync(false);
        return true;
      } catch (e) {
        console.warn('ProjetosVistas: falha ao sincronizar config de Chillers (salvo offline):', e);
        return false;
      } finally {
        chillerSyncInFlight = null;
      }
    })();
    return chillerSyncInFlight;
  }

  function scheduleChillerConfigSync() {
    saveChillerConfigLocal();
    setPendingChillerSync(true);
    if (chillerSyncTimer) clearTimeout(chillerSyncTimer);
    if (navigator.onLine === false) return;
    chillerSyncTimer = setTimeout(() => {
      chillerSyncTimer = null;
      syncChillerConfigNow();
    }, 800);
  }

  function getChillerConfig(dhId = activeDhId) {
    return chillerConfigMap[dhId] || null;
  }

  function ensureChillerConfig(dhId = activeDhId) {
    let cfg = chillerConfigMap[dhId];
    if (!cfg) {
      const units = buildDefaultChillerUnits(7, 7);
      cfg = {
        dhId,
        typicalPranchaId: null,
        typicalPranchaCode: '',
        typicalTags: [],
        generalPranchaId: null,
        generalPranchaCode: '',
        topSide: 'Norte',
        units,
        pins: buildDefaultChillerPins(units, 'Norte'),
        updatedAt: new Date().toISOString()
      };
      chillerConfigMap[dhId] = cfg;
    }
    if (!Array.isArray(cfg.units) || !cfg.units.length) {
      cfg.units = buildDefaultChillerUnits(7, 7);
    }
    if (!cfg.pins || typeof cfg.pins !== 'object') {
      cfg.pins = buildDefaultChillerPins(cfg.units, cfg.topSide || 'Norte');
    }
    return cfg;
  }

  function isCurrentPranchaTypical() {
    if (isSupportMode() || !activePranchaId) return false;
    const cfg = getChillerConfig(activeDhId);
    return Boolean(cfg && cfg.typicalPranchaId && cfg.typicalPranchaId === activePranchaId);
  }

  function isCurrentPranchaGeneral() {
    if (isSupportMode() || !activePranchaId) return false;
    const cfg = getChillerConfig(activeDhId);
    return Boolean(cfg && cfg.generalPranchaId && cfg.generalPranchaId === activePranchaId);
  }

  function getActiveChillerUnit() {
    if (!isCurrentPranchaTypical()) return null;
    const cfg = getChillerConfig(activeDhId);
    if (!cfg || !Array.isArray(cfg.units) || !cfg.units.length) return null;
    return cfg.units.find(u => u.id === activeChillerUnitId) || cfg.units[0];
  }

  function getChillerUnitById(unitId, dhId = activeDhId) {
    if (!unitId) return null;
    const up = String(unitId).trim().toUpperCase();
    const cfg = getChillerConfig(dhId);
    if (cfg && Array.isArray(cfg.units)) {
      const found = cfg.units.find(u => u.id.toUpperCase() === up);
      if (found) return found;
    }
    const m = /^CH-([SN])(\d{1,2})$/i.exec(up);
    if (m) {
      const side = m[1].toUpperCase() === 'S' ? 'Sul' : 'Norte';
      const pad = m[2].padStart(2, '0');
      return { id: `CH-${m[1].toUpperCase()}${pad}`, label: `Chiller ${side} ${pad}`, short: `${m[1].toUpperCase()}${pad}`, side, num: parseInt(m[2], 10) };
    }
    if (/^CH-[A-Z0-9]+(?:[-.][A-Z0-9]+)*$/i.test(up)) {
      return { id: up, label: `Chiller ${up}`, short: up, side: 'Chillers', num: 0 };
    }
    return null;
  }

  function parseChillerUnitFromTag(rawTag) {
    const m = /\s*-\s*(CH-[A-Z0-9]+(?:[-.][A-Z0-9]+)*)$/i.exec(String(rawTag || '').trim());
    return m ? m[1].toUpperCase() : null;
  }

  function applyDetectedChillersFromPdf(cfg, detectedList, { forcePins = false, silent = false } = {}) {
    if (!cfg || !Array.isArray(detectedList) || detectedList.length < 2) return false;
    const ys = detectedList.map(d => d.yPct).sort((a, b) => a - b);
    const midY = (ys[0] + ys[ys.length - 1]) / 2;
    const spreadY = ys[ys.length - 1] - ys[0];
    const topSide = cfg.topSide || 'Norte';
    const botSide = topSide === 'Norte' ? 'Sul' : 'Norte';

    const topItems = [];
    const botItems = [];
    detectedList.forEach(d => {
      if (spreadY > 0.08 && d.yPct > midY) botItems.push(d);
      else topItems.push(d);
    });
    topItems.sort((a, b) => a.xPct - b.xPct);
    botItems.sort((a, b) => a.xPct - b.xPct);

    const newUnits = [];
    const newPins = forcePins ? {} : Object.assign({}, cfg.pins || {});
    const addSide = (arr, side) => {
      arr.forEach((d, idx) => {
        newUnits.push({
          id: d.id,
          label: `Chiller ${d.id}`,
          short: d.id,
          side,
          num: idx + 1
        });
        if (forcePins || !newPins[d.id]) {
          newPins[d.id] = {
            xPct: Number(d.xPct.toFixed(4)),
            yPct: Number(Math.max(0.03, d.yPct - 0.015).toFixed(4))
          };
        }
      });
    };
    addSide(botItems, botSide);
    addSide(topItems, topSide);

    cfg.units = newUnits;
    cfg.pins = newPins;
    cfg.autoDetectedTags = true;
    cfg.updatedAt = new Date().toISOString();
    if (!cfg.units.some(u => u.id === activeChillerUnitId) && cfg.units.length) {
      activeChillerUnitId = cfg.units[0].id;
      safeLocalSet(CHILLER_ACTIVE_UNIT_KEY, activeChillerUnitId);
    }
    scheduleChillerConfigSync();
    autoEnsureAllChillerSpools(cfg.dhId || activeDhId, { silent: false });
    if (!silent && typeof toast === 'function') {
      toast(`❄️ ${newUnits.length} TAGs de Chillers detectadas automaticamente do PDF (${newUnits[0]?.id} … ${newUnits[newUnits.length - 1]?.id})!`);
    }
    return true;
  }

  function formatScopedChillerTag(baseTag, unitId) {
    const clean = String(baseTag || '').trim();
    if (!clean || !unitId) return clean;
    if (parseChillerUnitFromTag(clean)) return clean;
    return `${clean}-${String(unitId).trim().toUpperCase()}`;
  }

  function resolveScopedTag(tag, explicitUnitId = null) {
    const clean = String(tag || '').trim();
    if (!clean) return clean;
    if (parseChillerUnitFromTag(clean)) return clean;
    if (explicitUnitId) return formatScopedChillerTag(clean, explicitUnitId);
    const activeUnit = getActiveChillerUnit();
    return activeUnit ? formatScopedChillerTag(clean, activeUnit.id) : clean;
  }

  function computeChillerUnitStats(unitId, dhId = activeDhId) {
    const cfg = getChillerConfig(dhId);
    const dhCode = (catalog?.dhs || []).find(d => d.id === dhId)?.dhCode || getActiveDhCode();
    const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhCode) : dhCode;
    const upUnit = String(unitId || '').trim().toUpperCase();

    let tags = [];
    if (isCurrentPranchaTypical() && dhId === activeDhId && pranchaTags.length) {
      tags = Array.from(new Set(pranchaTags.map(t => t.tag)));
    } else if (cfg && Array.isArray(cfg.typicalTags) && cfg.typicalTags.length) {
      tags = cfg.typicalTags;
    }

    let total = 0, installed = 0, installedToday = 0, received = 0, rejected = 0, returned = 0, pending = 0;
    if (tags.length) {
      total = tags.length;
      for (let i = 0; i < tags.length; i++) {
        const scoped = formatScopedChillerTag(tags[i], upUnit);
        const sp = findSpoolByTag(scoped, dhCode, { raw: true });
        const stKey = getVisualStatusKey(sp);
        if (stKey === 'installed-today') { installed++; installedToday++; }
        else if (stKey === 'installed') installed++;
        else if (stKey === 'received') received++;
        else if (stKey === 'rejected') rejected++;
        else if (stKey === 'returned') returned++;
        else pending++;
      }
    } else {
      // Fallback direto pelos spools cadastrados do Chiller caso typicalTags ainda não tenha sido lido
      const statusRank = { installed: 5, received: 4, rejected: 3, returned: 2, 'not-started': 1 };
      const idx = getSpoolLookupIndex(getSpoolsList());
      const unitSpools = idx.byUnitAll.get(upUnit) || [];
      const byNorm = new Map();
      for (let i = 0; i < unitSpools.length; i++) {
        const it = unitSpools[i];
        const itDh = typeof normalizeDh === 'function' ? normalizeDh(it.dh) : it.dh;
        if (itDh !== dhNorm) continue;
        const n = normalizeTag(it.number);
        const prev = byNorm.get(n);
        if (!prev || (statusRank[it.status] || 0) > (statusRank[prev.status] || 0)
          || ((statusRank[it.status] || 0) === (statusRank[prev.status] || 0) && String(it.updatedAt || '') > String(prev.updatedAt || ''))) {
          byNorm.set(n, it);
        }
      }
      const uniqueUnitSpools = Array.from(byNorm.values());
      total = uniqueUnitSpools.length;
      uniqueUnitSpools.forEach(sp => {
        const stKey = getVisualStatusKey(sp);
        if (stKey === 'installed-today') { installed++; installedToday++; }
        else if (stKey === 'installed') installed++;
        else if (stKey === 'received') received++;
        else if (stKey === 'rejected') rejected++;
        else if (stKey === 'returned') returned++;
        else pending++;
      });
    }

    const pct = total ? Math.round((installed / total) * 100) : 0;
    const receivedPct = total ? Math.round((received / total) * 100) : 0;
    let state = 'pending';
    if (total > 0 && installed >= total) state = 'done';
    else if (installedToday > 0) state = 'today';
    else if (installed > 0) state = 'progress';
    else if (received > 0) state = 'received';
    else if (rejected > 0) state = 'rejected';
    return { total, installed, installedToday, received, rejected, returned, pending, pct, receivedPct, state };
  }

  loadMarkupsLocal();
  loadCopiesLocal();
  loadChillerConfigLocal();
  window.addEventListener('online', () => {
    if (hasPendingMarkupsSync()) syncMarkupsNow();
    else if (rootContainer) pullMarkupsRemote();
    if (hasPendingChillerSync()) syncChillerConfigNow();
    else if (rootContainer) pullChillerConfigRemote();
    if (rootContainer) syncCustomDocsWithCloud({ silent: true }).catch(() => { });
    updateOfflineCacheBtnUi();
  });
  window.addEventListener('offline', () => {
    updateOfflineCacheBtnUi();
  });

  /* ================= Persistência Local de PDFs Enviados (IndexedDB) ================= */
  const CUSTOM_PDF_DB = 'obraflow_custom_pdfs_v1';
  const CUSTOM_PDF_STORE = 'pdfs';

  function openCustomPdfDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const req = indexedDB.open(CUSTOM_PDF_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(CUSTOM_PDF_STORE)) {
          db.createObjectStore(CUSTOM_PDF_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function loadCustomDocsFromIdb() {
    try {
      const db = await openCustomPdfDb();
      if (!db) return;
      const rows = await new Promise((resolve, reject) => {
        const tx = db.transaction(CUSTOM_PDF_STORE, 'readonly');
        const req = tx.objectStore(CUSTOM_PDF_STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
      const existingIds = new Set(customDocs.map(d => d.id));
      for (const r of rows) {
        if (!r || !r.id) continue;
        if (r.isRevOverride && r.targetId) {
          revOverrides.set(String(r.targetId), r);
          continue;
        }
        if (existingIds.has(r.id)) continue;
        const nm = String(r.code || r.file || '');
        const isSpoolCadernoCode = /(?:^|[-_\s])021[1-46](?:[-_.\s]|$)|caderno/i.test(nm);
        // Auto-classifica DF-SUP (Desenho de Fabricação = Caderno de Suportes) e DE-SUP (Desenho Executivo = Prancha de Suportes)
        if (/DF[\s_-]*SUP/i.test(nm) && r.kind !== 'caderno-suporte') {
          r.kind = 'caderno-suporte';
          r.area = 'Caderno de Suportes';
          saveCustomDocToIdb(r);
        } else if (r.kind === 'prancha' && /suport|sup[-_ ]|fixa[cç]|hanger|apoio/i.test(nm)) {
          r.kind = (r.pages > 1) ? 'caderno-suporte' : 'suporte';
          r.area = r.kind === 'caderno-suporte' ? 'Caderno de Suportes' : 'Prancha de Suportes';
          saveCustomDocToIdb(r);
        } else if (r.kind === 'prancha' && isSpoolCadernoCode) {
          r.kind = 'caderno';
          r.area = 'Enviado pelo usuário';
          saveCustomDocToIdb(r);
        } else if (r.kind === 'caderno' && (!r.pages || r.pages === 1) && !isSpoolCadernoCode) {
          r.kind = 'prancha';
          r.area = 'Enviado pelo usuário';
          saveCustomDocToIdb(r);
        }
        customDocs.push(r);
        if (r.dhId && r.dhCode) ensureDhInCatalog(r.dhId, r.dhCode);
      }
    } catch (e) {
      console.warn('ProjetosVistas: aviso ao ler PDFs salvos no navegador:', e);
    }
  }

  async function saveCustomDocToIdb(docObj) {
    try {
      const db = await openCustomPdfDb();
      if (!db) return;
      await new Promise((resolve, reject) => {
        const tx = db.transaction(CUSTOM_PDF_STORE, 'readwrite');
        tx.objectStore(CUSTOM_PDF_STORE).put(docObj);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      console.warn('ProjetosVistas: aviso ao salvar PDF no IndexedDB:', e);
    }
  }

  async function deleteCustomDocFromIdb(docId) {
    try {
      const db = await openCustomPdfDb();
      if (!db) return;
      await new Promise((resolve, reject) => {
        const tx = db.transaction(CUSTOM_PDF_STORE, 'readwrite');
        tx.objectStore(CUSTOM_PDF_STORE).delete(docId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      console.warn('ProjetosVistas: aviso ao excluir PDF do IndexedDB:', e);
    }
  }

  /* ================= Sincronização na Nuvem de PDFs Enviados (Supabase Storage + app_metadata) ================= */
  const CUSTOM_PDFS_META_KEY = 'obraflow_custom_pdfs_index_v1';
  const CUSTOM_PDFS_BUCKET = 'spool-drawings';
  const DELETED_CUSTOM_DOCS_KEY = 'obraflow_proj_deleted_custom_docs_v1';
  const PDF_CHUNK_BYTES = 360 * 1024; // ~480 KB em base64 por linha no app_metadata
  let customDocsCloudLoaded = false;
  let customDocsSyncInFlight = null;
  let storageBucketUnavailable = false;

  function uint8ToBase64(bytes) {
    let binary = '';
    const sliceSize = 0x8000;
    for (let i = 0; i < bytes.length; i += sliceSize) {
      const chunk = bytes.subarray(i, i + sliceSize);
      binary += String.fromCharCode.apply(null, chunk);
    }
    return btoa(binary);
  }

  function base64ToUint8(b64) {
    const binary = atob(b64);
    const len = binary.length;
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) out[i] = binary.charCodeAt(i);
    return out;
  }

  async function uploadCustomPdfViaMetadataChunks(docObj) {
    if (typeof supabaseRestRequest !== 'function' || !docObj?.arrayBuffer) return false;
    const bytes = new Uint8Array(docObj.arrayBuffer);
    const total = Math.max(1, Math.ceil(bytes.length / PDF_CHUNK_BYTES));
    const safeId = sanitizeStorageSegment(docObj.id || ('doc-' + Date.now()));
    const prefix = `obraflow_pdf_blob_${safeId}_c`;
    const batchSize = 4;
    for (let start = 0; start < total; start += batchSize) {
      const batch = [];
      for (let i = start; i < Math.min(total, start + batchSize); i++) {
        const slice = bytes.subarray(i * PDF_CHUNK_BYTES, Math.min(bytes.length, (i + 1) * PDF_CHUNK_BYTES));
        const b64 = uint8ToBase64(slice);
        batch.push(
          supabaseRestRequest('app_metadata?on_conflict=key', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates' },
            body: JSON.stringify({
              key: `${prefix}${i}`,
              value: {
                v: 1,
                docId: docObj.id,
                i,
                total,
                b64
              }
            }),
            queueOffline: false,
            timeoutMs: 30000
          })
        );
      }
      await Promise.all(batch);
    }
    docObj.storageType = 'app_metadata_chunks';
    docObj.storageBucket = 'app_metadata';
    docObj.storagePath = `app_metadata_chunks:${safeId}`;
    docObj.storagePrefix = prefix;
    docObj.storageChunks = total;
    docObj.storageBytes = bytes.length;
    docObj.updatedAt = new Date().toISOString();
    await saveCustomDocToIdb(docObj);
    return true;
  }

  async function downloadCustomPdfViaMetadataChunks(docObj) {
    if (typeof supabaseRestRequest !== 'function') throw new Error('Conexão com Supabase indisponível.');
    const prefix = docObj.storagePrefix || (`obraflow_pdf_blob_${String(docObj.storagePath || '').replace(/^app_metadata_chunks:/, '')}_c`);
    const total = Number(docObj.storageChunks) || 1;
    const parts = new Array(total);
    let totalBytes = 0;
    const batchSize = 4;
    for (let start = 0; start < total; start += batchSize) {
      const batch = [];
      for (let i = start; i < Math.min(total, start + batchSize); i++) {
        batch.push(
          supabaseRestRequest(`app_metadata?key=eq.${encodeURIComponent(`${prefix}${i}`)}&select=value`, {
            method: 'GET',
            queueOffline: false,
            flushPending: false,
            timeoutMs: 25000
          }).then(rows => {
            const b64 = Array.isArray(rows) && rows[0]?.value?.b64 ? rows[0].value.b64 : '';
            if (!b64) throw new Error(`Parte ${i + 1}/${total} do PDF não encontrada na nuvem.`);
            const chunk = base64ToUint8(b64);
            parts[i] = chunk;
            totalBytes += chunk.length;
          })
        );
      }
      await Promise.all(batch);
    }
    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const part of parts) {
      merged.set(part, offset);
      offset += part.length;
    }
    return merged.buffer;
  }

  function getDeletedCustomDocIds() {
    try {
      const arr = JSON.parse(localStorage.getItem(DELETED_CUSTOM_DOCS_KEY) || '[]');
      return new Set(Array.isArray(arr) ? arr.map(String) : []);
    } catch (_) {
      return new Set();
    }
  }

  function addDeletedCustomDocId(docId) {
    if (!docId) return;
    const set = getDeletedCustomDocIds();
    set.add(String(docId));
    safeLocalSet(DELETED_CUSTOM_DOCS_KEY, JSON.stringify(Array.from(set)));
  }

  function sanitizeStorageSegment(str) {
    return String(str || 'doc')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '') || 'doc';
  }

  function buildCustomPdfStoragePath(docObj) {
    const idPart = sanitizeStorageSegment(docObj?.id || ('doc-' + Date.now()));
    if (docObj?.isRevOverride) {
      return `projetos-vistas/revs/${idPart}.pdf`;
    }
    const dhPart = sanitizeStorageSegment(docObj?.dhId || activeDhId || 'dh-04');
    return `projetos-vistas/${dhPart}/${idPart}.pdf`;
  }

  async function getStorageClient(timeoutMs = 6000) {
    if (typeof waitForSupabaseClient === 'function') {
      try {
        const c = await waitForSupabaseClient(timeoutMs);
        if (c?.storage) return c;
      } catch (_) { }
    }
    if (typeof getSupabase === 'function') {
      const c = getSupabase();
      if (c?.storage) return c;
    }
    return null;
  }

  function getSupabaseStorageAuth() {
    const baseUrl = (typeof supabaseUrl === 'string' && supabaseUrl) ? supabaseUrl.replace(/\/+$/, '') : '';
    const apiKey = (typeof supabaseKey === 'string' && supabaseKey) ? supabaseKey : '';
    if (!baseUrl || !apiKey) return null;
    return {
      baseUrl,
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${apiKey}`
      }
    };
  }

  function encodeStoragePath(path) {
    return String(path || '')
      .split('/')
      .filter(Boolean)
      .map(seg => encodeURIComponent(seg))
      .join('/');
  }

  async function uploadCustomPdfToCloud(docObj) {
    if (!docObj || !docObj.arrayBuffer || navigator.onLine === false) return false;
    // 1) Tenta bucket Supabase Storage se disponível
    if (!storageBucketUnavailable) {
      try {
        const path = (docObj.storageType !== 'app_metadata_chunks' && docObj.storagePath)
          ? docObj.storagePath
          : buildCustomPdfStoragePath(docObj);
        const blob = new Blob([docObj.arrayBuffer], { type: 'application/pdf' });
        const auth = getSupabaseStorageAuth();
        if (auth) {
          const resp = await fetch(`${auth.baseUrl}/storage/v1/object/${CUSTOM_PDFS_BUCKET}/${encodeStoragePath(path)}`, {
            method: 'POST',
            headers: {
              ...auth.headers,
              'Content-Type': 'application/pdf',
              'x-upsert': 'true',
              'cache-control': '3600'
            },
            body: blob
          });
          if (resp.ok) {
            docObj.storageType = 'supabase_storage';
            docObj.storageBucket = CUSTOM_PDFS_BUCKET;
            docObj.storagePath = path;
            docObj.updatedAt = new Date().toISOString();
            await saveCustomDocToIdb(docObj);
            return true;
          }
          const detail = await resp.text().catch(() => '');
          if (resp.status === 404 || /NoSuchBucket|Bucket not found/i.test(detail)) {
            storageBucketUnavailable = true;
          }
        }
      } catch (e) {
        console.warn('ProjetosVistas: Storage indisponível, usando sincronização via app_metadata:', e);
      }
    }
    // 2) Fallback automático garantido via chunks no app_metadata (não depende de bucket)
    try {
      return await uploadCustomPdfViaMetadataChunks(docObj);
    } catch (e) {
      console.warn('ProjetosVistas: falha ao enviar PDF para a nuvem:', docObj?.code || docObj?.id, e);
      return false;
    }
  }

  async function downloadCustomPdfFromCloud(docObj) {
    if (!docObj?.storagePath) return null;
    if (navigator.onLine === false) {
      throw new Error('PDF salvo na nuvem, mas este aparelho está sem internet. Conecte-se para baixar ou clique em "Salvar Offline".');
    }
    if (docObj.storageType === 'app_metadata_chunks' || String(docObj.storagePath).startsWith('app_metadata_chunks:')) {
      return await downloadCustomPdfViaMetadataChunks(docObj);
    }
    const bucket = docObj.storageBucket || CUSTOM_PDFS_BUCKET;
    const auth = getSupabaseStorageAuth();
    if (auth) {
      const resp = await fetch(`${auth.baseUrl}/storage/v1/object/${bucket}/${encodeStoragePath(docObj.storagePath)}`, {
        method: 'GET',
        headers: auth.headers
      });
      if (resp.ok) return await resp.arrayBuffer();
      const detail = await resp.text().catch(() => '');
      throw new Error(`Falha ao baixar PDF da nuvem (HTTP ${resp.status}): ${detail || resp.statusText}`);
    }
    const client = await getStorageClient(8000);
    if (!client) throw new Error('Serviço de arquivos na nuvem indisponível no momento.');
    const { data, error } = await client.storage.from(bucket).download(docObj.storagePath);
    if (error || !data) throw (error || new Error('Falha ao baixar PDF da nuvem.'));
    return await data.arrayBuffer();
  }

  async function removeCustomPdfFromCloud(docObj) {
    if (!docObj?.storagePath || navigator.onLine === false) return;
    try {
      if (docObj.storageType === 'app_metadata_chunks' || String(docObj.storagePath).startsWith('app_metadata_chunks:')) {
        if (typeof supabaseRestRequest === 'function' && docObj.storagePrefix) {
          await supabaseRestRequest(`app_metadata?key=like.${encodeURIComponent(docObj.storagePrefix + '*')}`, {
            method: 'DELETE',
            queueOffline: false,
            timeoutMs: 12000
          });
        }
        return;
      }
      const bucket = docObj.storageBucket || CUSTOM_PDFS_BUCKET;
      const auth = getSupabaseStorageAuth();
      if (auth) {
        await fetch(`${auth.baseUrl}/storage/v1/object/${bucket}/${encodeStoragePath(docObj.storagePath)}`, {
          method: 'DELETE',
          headers: auth.headers
        });
        return;
      }
      const client = await getStorageClient(5000);
      if (!client) return;
      await client.storage.from(bucket).remove([docObj.storagePath]);
    } catch (e) {
      console.warn('ProjetosVistas: aviso ao remover PDF da nuvem:', e);
    }
  }

  function serializeCustomDocMeta(doc) {
    if (!doc || !doc.id) return null;
    const { arrayBuffer, ...rest } = doc;
    return {
      ...rest,
      updatedAt: doc.updatedAt || new Date().toISOString()
    };
  }

  async function fetchRemoteCustomDocsIndex() {
    if (typeof supabaseRestRequest !== 'function' || navigator.onLine === false) return null;
    try {
      const rows = await supabaseRestRequest(`app_metadata?key=eq.${CUSTOM_PDFS_META_KEY}&select=value`, {
        method: 'GET',
        queueOffline: false,
        flushPending: false,
        timeoutMs: 8000
      });
      return (Array.isArray(rows) && rows[0]?.value && typeof rows[0].value === 'object') ? rows[0].value : null;
    } catch (e) {
      console.warn('ProjetosVistas: aviso ao consultar índice de PDFs na nuvem:', e);
      return null;
    }
  }

  async function applyRemoteCustomDocsIndex(remoteVal) {
    if (!remoteVal || typeof remoteVal !== 'object') return { added: 0, updated: 0 };
    let added = 0;
    let updated = 0;

    // 1) Merge de IDs excluídos
    const deletedSet = getDeletedCustomDocIds();
    if (Array.isArray(remoteVal.deletedIds)) {
      let delChanged = false;
      for (const id of remoteVal.deletedIds) {
        if (!deletedSet.has(String(id))) {
          deletedSet.add(String(id));
          delChanged = true;
        }
      }
      if (delChanged) safeLocalSet(DELETED_CUSTOM_DOCS_KEY, JSON.stringify(Array.from(deletedSet)));
    }
    for (let i = customDocs.length - 1; i >= 0; i--) {
      if (deletedSet.has(String(customDocs[i].id))) {
        const rem = customDocs.splice(i, 1)[0];
        deleteCustomDocFromIdb(rem.id);
        updated++;
      }
    }

    // 2) Merge de hiddenIds (arquivos do manifest ocultados)
    if (Array.isArray(remoteVal.hiddenIds) && remoteVal.hiddenIds.length) {
      const hidden = getHiddenDocIds();
      let hChanged = false;
      for (const id of remoteVal.hiddenIds) {
        if (!hidden.has(String(id))) {
          hidden.add(String(id));
          hChanged = true;
        }
      }
      if (hChanged) safeLocalSet(HIDDEN_DOCS_KEY, JSON.stringify(Array.from(hidden)));
    }

    // 3) Merge de kindOverrides (arquivos do manifest movidos entre abas)
    if (remoteVal.kindOverrides && typeof remoteVal.kindOverrides === 'object') {
      const localOv = getDocKindOverrides();
      let ovChanged = false;
      for (const [docId, kind] of Object.entries(remoteVal.kindOverrides)) {
        if (kind && !localOv[docId]) {
          localOv[docId] = kind;
          ovChanged = true;
          updated++;
        }
      }
      if (ovChanged) safeLocalSet(DOC_KIND_OVERRIDES_KEY, JSON.stringify(localOv));
    }

    // 3b) Merge de nameOverrides (arquivos do manifest renomeados)
    if (remoteVal.nameOverrides && typeof remoteVal.nameOverrides === 'object') {
      const localNames = getDocNameOverrides();
      let nameChanged = false;
      for (const [docId, entry] of Object.entries(remoteVal.nameOverrides)) {
        const remoteCode = typeof entry === 'string' ? entry.trim() : String(entry?.code || '').trim();
        if (!remoteCode) continue;
        const remoteTime = typeof entry === 'object' ? (Date.parse(entry?.updatedAt || '') || 0) : 0;
        const localEntry = localNames[docId];
        const localCode = typeof localEntry === 'string' ? localEntry.trim() : String(localEntry?.code || '').trim();
        const localTime = typeof localEntry === 'object' ? (Date.parse(localEntry?.updatedAt || '') || 0) : 0;
        if (!localCode || remoteTime > localTime) {
          localNames[docId] = {
            code: remoteCode,
            updatedAt: (typeof entry === 'object' && entry?.updatedAt) ? entry.updatedAt : new Date().toISOString()
          };
          nameChanged = true;
          updated++;
        }
      }
      if (nameChanged) safeLocalSet(DOC_NAME_OVERRIDES_KEY, JSON.stringify(localNames));
    }

    // 4) Merge de customDocs remotos
    if (Array.isArray(remoteVal.docs)) {
      for (const rd of remoteVal.docs) {
        if (!rd || !rd.id || deletedSet.has(String(rd.id))) continue;
        const existing = customDocs.find(d => String(d.id) === String(rd.id));
        if (existing) {
          const remoteTime = Date.parse(rd.updatedAt || '') || 0;
          const localTime = Date.parse(existing.updatedAt || '') || 0;
          if (!existing.storagePath && rd.storagePath) {
            existing.storagePath = rd.storagePath;
            existing.storageBucket = rd.storageBucket || CUSTOM_PDFS_BUCKET;
          }
          if (remoteTime > localTime) {
            const prevPages = existing.pages || 0;
            const prevStoragePath = existing.storagePath || '';
            const prevRev = existing.rev || '';
            existing.code = rd.code || existing.code;
            existing.kind = rd.kind || existing.kind;
            existing.area = rd.area || existing.area;
            if (typeof rd.customRenamed === 'boolean') existing.customRenamed = rd.customRenamed;
            existing.rev = rd.rev || existing.rev;
            existing.pavimento = rd.pavimento || existing.pavimento;
            existing.title = rd.title || existing.title;
            existing.pages = rd.pages || existing.pages;
            existing.dhId = rd.dhId || existing.dhId;
            existing.dhCode = rd.dhCode || existing.dhCode;
            if (rd.storagePath && (rd.storagePath !== prevStoragePath || (rd.pages && rd.pages !== prevPages) || (rd.rev && rd.rev !== prevRev))) {
              existing.storagePath = rd.storagePath;
              existing.storageBucket = rd.storageBucket || CUSTOM_PDFS_BUCKET;
              existing.arrayBuffer = null;
            }
            existing.updatedAt = rd.updatedAt;
            await saveCustomDocToIdb(existing);
            clearSpoolCadernoCaches();
            updated++;
          }
        } else {
          const merged = { ...rd, arrayBuffer: null };
          customDocs.push(merged);
          if (merged.dhId && merged.dhCode) ensureDhInCatalog(merged.dhId, merged.dhCode);
          await saveCustomDocToIdb(merged);
          added++;
        }
      }
    }

    // 5) Merge de revOverrides remotos
    if (Array.isArray(remoteVal.revOverrides)) {
      for (const rov of remoteVal.revOverrides) {
        if (!rov || !rov.targetId) continue;
        const key = String(rov.targetId);
        const existing = revOverrides.get(key);
        const remoteTime = Date.parse(rov.updatedAt || '') || 0;
        const localTime = Date.parse(existing?.updatedAt || '') || 0;
        if (!existing || remoteTime > localTime) {
          const keepBuf = existing && existing.storagePath === rov.storagePath ? existing.arrayBuffer : null;
          const merged = { ...rov, isRevOverride: true, arrayBuffer: keepBuf };
          revOverrides.set(key, merged);
          await saveCustomDocToIdb(merged);
          updated++;
        }
      }
    }

    return { added, updated };
  }

  async function pushCustomDocsIndexToCloud({ uploadPendingBinaries = true } = {}) {
    if (typeof supabaseRestRequest !== 'function' || navigator.onLine === false) return false;
    try {
      if (uploadPendingBinaries) {
        for (const doc of customDocs) {
          if (doc && doc.arrayBuffer && !doc.storagePath) {
            await uploadCustomPdfToCloud(doc);
          }
        }
        for (const ov of revOverrides.values()) {
          if (ov && ov.arrayBuffer && !ov.storagePath) {
            await uploadCustomPdfToCloud(ov);
          }
        }
      }

      // Mescla com índice remoto atual antes de sobrescrever
      const remoteVal = await fetchRemoteCustomDocsIndex();
      if (remoteVal) {
        await applyRemoteCustomDocsIndex(remoteVal);
      }

      const deletedSet = getDeletedCustomDocIds();
      const docsPayload = customDocs
        .filter(d => d && d.id && d.storagePath && !deletedSet.has(String(d.id)))
        .map(serializeCustomDocMeta)
        .filter(Boolean);
      const revPayload = Array.from(revOverrides.values())
        .filter(ov => ov && ov.targetId && ov.storagePath)
        .map(serializeCustomDocMeta)
        .filter(Boolean);

      await supabaseRestRequest('app_metadata?on_conflict=key', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({
          key: CUSTOM_PDFS_META_KEY,
          value: {
            version: 1,
            updatedAt: new Date().toISOString(),
            updatedBy: window.currentUser?.name || 'Operador',
            docs: docsPayload,
            revOverrides: revPayload,
            kindOverrides: getDocKindOverrides(),
            nameOverrides: getDocNameOverrides(),
            hiddenIds: Array.from(getHiddenDocIds()),
            deletedIds: Array.from(deletedSet)
          }
        }),
        queueOffline: false,
        timeoutMs: 15000
      });
      return true;
    } catch (e) {
      console.warn('ProjetosVistas: falha ao sincronizar índice de PDFs na nuvem:', e);
      return false;
    }
  }

  async function pullCustomDocsRemote({ silent = true } = {}) {
    if (typeof supabaseRestRequest !== 'function' || navigator.onLine === false) return { added: 0, updated: 0 };
    const remoteVal = await fetchRemoteCustomDocsIndex();
    customDocsCloudLoaded = true;
    if (!remoteVal) return { added: 0, updated: 0 };
    const res = await applyRemoteCustomDocsIndex(remoteVal);
    if ((res.added > 0 || res.updated > 0) && rootContainer) {
      updateManagePdfsBadge();
      refreshOfflineCacheStatus().catch(() => { });
      if (isSheet2dMode()) {
        renderPranchaSidebarList();
        const list = getActiveSheetList();
        if (!activePranchaId && list.length) {
          await loadPrancha(list[0].id);
        }
      } else if (isAnyCadernoMode()) {
        renderCadernoSelector();
        const list = getCadernosList();
        if (!activeCadernoId && list.length) {
          await loadCaderno(list[0].id);
        }
      }
      if (!silent && typeof toast === 'function') {
        toast(`☁️ ${res.added + res.updated} projeto(s) sincronizado(s) da nuvem!`);
      }
    }
    return res;
  }

  async function syncCustomDocsWithCloud({ silent = true } = {}) {
    if (customDocsSyncInFlight) return customDocsSyncInFlight;
    if (typeof supabaseRestRequest !== 'function' || navigator.onLine === false) return { added: 0, updated: 0, uploaded: 0 };
    customDocsSyncInFlight = (async () => {
      try {
        const res = await pullCustomDocsRemote({ silent });
        const unsyncedCount = customDocs.filter(d => d && d.arrayBuffer && !d.storagePath).length
          + Array.from(revOverrides.values()).filter(ov => ov && ov.arrayBuffer && !ov.storagePath).length;
        const hasLocalOverrides = Object.keys(getDocKindOverrides()).length > 0
          || Object.keys(getDocNameOverrides()).length > 0
          || getHiddenDocIds().size > 0;
        let uploaded = 0;
        if (unsyncedCount > 0 || hasLocalOverrides) {
          const ok = await pushCustomDocsIndexToCloud({ uploadPendingBinaries: true });
          if (ok && unsyncedCount > 0) {
            const remaining = customDocs.filter(d => d && d.arrayBuffer && !d.storagePath).length
              + Array.from(revOverrides.values()).filter(ov => ov && ov.arrayBuffer && !ov.storagePath).length;
            uploaded = Math.max(0, unsyncedCount - remaining);
            if (uploaded > 0 && typeof toast === 'function') {
              toast(`☁️ ${uploaded} PDF(s) enviado(s) para a nuvem! Agora já aparecem no tablet e em outros aparelhos.`);
            } else if (!silent && remaining > 0 && typeof toast === 'function') {
              toast(`Não foi possível enviar ${remaining} PDF(s) para a nuvem. Verifique a conexão.`, true);
            }
          }
        }
        return { ...res, uploaded };
      } finally {
        customDocsSyncInFlight = null;
      }
    })();
    return customDocsSyncInFlight;
  }

  function detectDhFromFilename(fileName) {
    const s = String(fileName || '');
    let m = s.match(/\bDH[\s_-]*0?(\d{1,2})\b/i);
    if (!m) m = s.match(/-[123]\.0?(\d{1,2})(?:[\s_(.-]|$)/);
    if (m) {
      const num = parseInt(m[1], 10);
      if (num >= 1 && num <= 20) {
        const pad = String(num).padStart(2, '0');
        return { id: `dh-${pad}`, dhCode: `DH ${pad}` };
      }
    }
    return { id: activeDhId || 'dh-04', dhCode: getActiveDhCode() };
  }

  function parseUserDhInput(raw) {
    const m = String(raw || '').match(/(\d{1,2})/);
    if (!m) return null;
    const num = parseInt(m[1], 10);
    if (num < 1 || num > 30) return null;
    const pad = String(num).padStart(2, '0');
    return { id: `dh-${pad}`, dhCode: `DH ${pad}` };
  }

  function ensureDhInCatalog(dhId, dhCode) {
    if (!catalog) catalog = { version: 1, dhs: [] };
    if (!Array.isArray(catalog.dhs)) catalog.dhs = [];
    if (catalog.dhs.some(d => d.id === dhId)) return;
    catalog.dhs.push({
      id: dhId,
      dhCode,
      label: `${dhCode} — Projetos Enviados`,
      manifestUrl: null,
      planta3dId: null,
      pranchasCount: 0,
      cadernosCount: 0
    });
    catalog.dhs.sort((a, b) => a.id.localeCompare(b.id, 'pt-BR', { numeric: true }));
    const sel = $('pvDhSelect');
    if (sel) {
      sel.innerHTML = catalog.dhs.map(d =>
        `<option value="${escHtml(d.id)}" ${d.id === activeDhId ? 'selected' : ''}>🏗️ ${escHtml(d.label)}</option>`
      ).join('');
    }
  }

  function matchesStatusFilter(stKey) {
    if (pranchaStatusFilter === 'all') return true;
    if (pranchaStatusFilter === 'installed') return stKey === 'installed' || stKey === 'installed-today';
    if (pranchaStatusFilter === 'received') return stKey === 'received' || stKey === 'received-today' || stKey === 'received-partial';
    if (pranchaStatusFilter === 'not-started') return stKey === 'not-started' || stKey === 'unregistered';
    return stKey === pranchaStatusFilter;
  }

  function matchesKindFilter(m) {
    if (pranchaKindFilter === 'all') return true;
    if (!m) return false;
    if (m.kind === 'text') return true;
    if (pranchaKindFilter === 'cavalete') return m.kind === 'region';
    if (pranchaKindFilter === 'spools') return !!m.linkedTag || !!m.isAutoTraced;
    if (pranchaKindFilter === 'straight') {
      if (m.linkedTag) return tagMatchesKindFilter(m.linkedTag);
      return m.kind === 'pipe' && !m.hasTee && (!Array.isArray(m.points) || m.points.length <= 2);
    }
    if (pranchaKindFilter === 'derivation') {
      if (m.linkedTag) return tagMatchesKindFilter(m.linkedTag);
      return m.kind === 'pipe' && (!!m.hasTee || (Array.isArray(m.points) && m.points.length > 2) || !m.linkedTag);
    }
    return true;
  }

  const GEOM_CACHE_KEY = 'obraflow_spool_geom_cache_v5';
  let cadernoGeomCache = {}; // tag -> 'straight' | 'derivation' (lido do BOM do Caderno de Fabricação)
  let cadernoGeomScannedFiles = new Set();
  try {
    localStorage.removeItem('obraflow_spool_geom_cache_v4');
    const rawGeom = localStorage.getItem(GEOM_CACHE_KEY);
    if (rawGeom) cadernoGeomCache = JSON.parse(rawGeom) || {};
  } catch (_) { cadernoGeomCache = {}; }

  function saveGeomCache() {
    try { localStorage.setItem(GEOM_CACHE_KEY, JSON.stringify(cadernoGeomCache)); } catch (_) { }
  }

  function parseDiameterInches(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    if (typeof window.spoolDiameterInches === 'function') {
      const parsed = window.spoolDiameterInches(raw);
      if (parsed !== null) return parsed;
    }
    const s = String(raw).toUpperCase().replace(',', '.');
    const dn = s.match(/DN\s*(\d{2,3})/);
    if (dn) {
      const mm = parseInt(dn[1], 10);
      const dnMap = { 15: 0.5, 20: 0.75, 25: 1, 32: 1.25, 40: 1.5, 50: 2, 65: 2.5, 80: 3, 100: 4, 125: 5, 150: 6, 200: 8, 250: 10, 300: 12, 350: 14, 400: 16, 450: 18, 500: 20, 600: 24 };
      return dnMap[mm] ?? (mm / 25.4);
    }
    const mixed = s.match(/(\d+)[\s.\-]+(\d+)\s*\/\s*(\d+)/);
    if (mixed) {
      const den = parseInt(mixed[3], 10);
      if (den > 0) return parseInt(mixed[1], 10) + (parseInt(mixed[2], 10) / den);
    }
    const simpleFrac = s.match(/(?:^|\s)(\d+)\s*\/\s*(\d+)/);
    if (simpleFrac) {
      const den = parseInt(simpleFrac[2], 10);
      if (den > 0) return parseInt(simpleFrac[1], 10) / den;
    }
    const num = s.match(/(\d+(?:\.\d+)?)/);
    return num ? parseFloat(num[1]) : null;
  }

  async function scanCadernoForSpoolTypes(cad) {
    if (!cad || isAnySupportMode()) return;
    const fKey = cad.id + '::' + cad.file;
    if (cadernoGeomScannedFiles.has(fKey)) return;
    cadernoGeomScannedFiles.add(fKey);
    try {
      const pdfjs = await ensurePdfJs();
      setBusy(`Lendo Retos (Anel) × Derivações/Fechamentos no caderno ${cad.code}…`);
      const doc = await loadPdfDocument(pdfjs, cad);
      // Conexões que caracterizam curva/redução/fechamento (NÃO inclui TEE MEC ou MEIA LUVA acoplados em tubos retos do anel)
      const fittingDerivRe = /\b(CURVA|ELBOW|JOELHO|REDU[CÇ][AÃ]O|REDUCER|WELDOLET|SOCKOLET|DERIVA[CÇ][AÃ]O|LATERAL|RAMAL|FECHAMENTO|CAVALETE|T[EÊ]\s+(?:DE\s+)?(?:REDU|IGUAL|SOLD|90|RANH)|TEE\s+(?:RED|EQUAL|90|WELD))\b/i;
      let count = 0;
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        const tc = await page.getTextContent();
        const text = (tc.items || []).map(i => i.str).join(' ').replace(/\s+/g, ' ');
        const spMatch = text.match(/SPOOL\s*No\.?\s*:?\s*(\d{4})/i);
        let tags = spMatch ? [spMatch[1]] : Array.from(new Set((text.match(/\b\d{4}\b/g) || []).filter(t => {
          const n = parseInt(t, 10);
          return !(n >= 2020 && n <= 2035) && t !== '9900' && t !== '3931';
        })));
        // Só classifica páginas de ficha individual (ignora capa e índice geral com > 6 TAGs)
        if (!tags.length || tags.length > 6) continue;
        // Separa tabela de TUBOS da tabela de CONEXÕES para ler o diâmetro do tubo principal sem confundir com saídas/bocais
        const [tubSec = '', conSec = ''] = text.split(/CONEX[ÕO]ES/i);
        const tubDiamMatch = tubSec.match(/(?:PONTA\s*RETA|SCH\s*\d+|TUBO[^"]*?|Ø)\s*(\d+(?:[\s.\-]*1\/2|\.\d+)?)\s*(?:"|''|POL)|(\d+(?:[\s.\-]*1\/2|\.\d+)?)\s*(?:"|''|POL)\s*(?:SCH|A53|API|CARBONO|PONTA)|DN\s*(\d{2,3})/i);
        const mainDiamIn = tubDiamMatch
          ? (tubDiamMatch[3] ? parseInt(tubDiamMatch[3], 10) / 25.4 : parseDiameterInches(tubDiamMatch[1] || tubDiamMatch[2]))
          : null;
        const loc = classifySpoolSectorFromDoc(cad, text);
        const forcedByDiam = (mainDiamIn !== null && typeof window.spoolResolveForcedTypeBySectorDiameter === 'function')
          ? window.spoolResolveForcedTypeBySectorDiameter(loc.area, mainDiamIn)
          : '';
        const typMatch = text.match(/T[ÍI]PICOS\s*=\s*(\d+)/i);
        const isTypicalMulti = typMatch ? parseInt(typMatch[1], 10) >= 3 : false;
        const isSmallBranch = mainDiamIn !== null && mainDiamIn <= 4.1; // <= 4" (2", 2 1/2", 3", 4") -> ramal/fechamento de máquina
        const hasCurveOrRed = fittingDerivRe.test(conSec || text);
        const kind = forcedByDiam === 'branch'
          ? 'derivation'
          : (forcedByDiam === 'straight'
            ? 'straight'
            : ((isTypicalMulti || isSmallBranch || hasCurveOrRed) ? 'derivation' : 'straight'));
        for (const t of tags) {
          cadernoGeomCache[normalizeTag(t)] = kind;
          count++;
        }
      }
      saveGeomCache();
      try { await doc.destroy(); } catch (_) { }
      setStatusMsg(`Caderno ${cad.code} analisado (${count} spools classificados entre Retos do Anel e Derivações/Fechamentos).`);
      renderPranchaHotspots();
      renderPranchaMarkups();
      renderPranchaTagsPanel();
    } catch (e) {
      console.warn('ProjetosVistas: aviso ao ler tipos no caderno:', e);
    } finally {
      setBusy('');
    }
  }

  async function ensurePranchaCadernosScanned() {
    if (isAnySupportMode()) return;
    if (pranchaKindFilter !== 'straight' && pranchaKindFilter !== 'derivation') return;
    const curPrancha = getActiveSheetList().find(p => p.id === activePranchaId);
    const cadList = getCadernosList();
    const toScan = [];
    const seen = new Set();
    const pushCad = (cad) => {
      if (!cad || seen.has(cad.id)) return;
      seen.add(cad.id);
      toScan.push(cad);
    };
    if (curPrancha?.cadernoId) {
      pushCad(cadList.find(c => c.id === curPrancha.cadernoId));
    }
    for (const t of pranchaTags) {
      pushCad(findCadernoForTag(t.tag));
    }
    if (!toScan.length && cadList[0]) pushCad(cadList[0]);
    for (const cad of toScan) {
      await scanCadernoForSpoolTypes(cad);
    }
  }

  function getSpoolGeomKind(tag) {
    const baseTag = stripTagInstanceSuffix(tag);
    const tk = normalizeTag(tag);
    const baseTk = normalizeTag(baseTag);
    const sp = findSpoolByTag(tag) || (baseTag !== tag ? findSpoolByTag(baseTag) : null);
    const curPrancha = getActiveSheetList().find(p => p.id === activePranchaId);
    const sectorHint = sp?.area || (curPrancha ? classifySpoolSectorFromDoc(curPrancha).area : '');
    // 0) Regra fixa da obra por setor e diâmetro:
    //    - SUPERCORE / Corredor Gerador: 6" -> straight, < 6" -> derivation
    //    - Corredor FW A / FW B (Fan Wall): 10" -> straight, < 10" -> derivation
    if (sp && sp.type !== 'valve' && sp.diameter && typeof window.spoolResolveForcedTypeBySectorDiameter === 'function') {
      const forced = window.spoolResolveForcedTypeBySectorDiameter(sectorHint, sp.diameter);
      if (forced === 'branch') return 'derivation';
      if (forced === 'straight') return 'straight';
    }
    // 1) Se o usuário marcou explicitamente como Derivação ('branch') no Controle de Spools -> respeita!
    if (sp && sp.type === 'branch') return 'derivation';
    // 2) BOM (Lista de Materiais) do Caderno de Fabricação -> fonte exata de engenharia!
    //    (Tem prioridade sobre sp.type === 'straight', pois o Controle de Spools define type='straight' por padrão em todos os spools.)
    if (cadernoGeomCache[tk]) return cadernoGeomCache[tk];
    if (cadernoGeomCache[baseTk]) return cadernoGeomCache[baseTk];
    // 3) Se o diâmetro cadastrado é <= 4" (fechamento de máquina / ramal de Fan Wall ou CRAH) -> derivação!
    const diamIn = parseDiameterInches(sp?.diameter);
    if (diamIn !== null && diamIn <= 4.1) return 'derivation';
    // 4) Se a mesma TAG repete >= 3 vezes na mesma prancha (padrão de fechamento típico de Fan Wall / CRAH) -> derivação!
    const occCount = pranchaTags.filter(t => normalizeTag(t.baseTag || stripTagInstanceSuffix(t.tag)) === baseTk).length;
    if (occCount >= 3) return 'derivation';
    // 5) Fallback: descrição/notas (não usa sp.area para não confundir corredor de Fan Wall com derivação)
    const txt = `${sp?.part || ''} ${sp?.notes || ''}`;
    if (/deriv|curva|fechamento|ramal|drop/i.test(txt)) return 'derivation';
    return 'straight';
  }

  function tagMatchesKindFilter(tag) {
    if (pranchaKindFilter === 'all' || pranchaKindFilter === 'spools') return true;
    if (pranchaKindFilter === 'cavalete') return false;
    const geom = getSpoolGeomKind(tag);
    return pranchaKindFilter === 'derivation' ? (geom === 'derivation') : (geom === 'straight');
  }

  function isSupportMode() {
    return activeMode === 'suportes';
  }

  function isSupportCadernoMode() {
    return activeMode === 'cadernos-suporte';
  }

  function isAnySupportMode() {
    return activeMode === 'suportes' || activeMode === 'cadernos-suporte';
  }

  function isSheet2dMode() {
    return activeMode === 'pranchas' || activeMode === 'suportes';
  }

  function isCadernoMode() {
    return activeMode === 'cadernos' || activeMode === 'cadernos-suporte';
  }

  function getActivePranchaKey() {
    const unit = getActiveChillerUnit();
    const unitPart = unit ? `::unit::${unit.id}` : '';
    return `${isSupportMode() ? 'sup::' : ''}${activeDhId}::${activePranchaId || 'none'}::p${pranchaPageNum}${unitPart}`;
  }

  function getActivePranchaMarkups() {
    const store = getActiveMarkupsStore();
    return Object.values(store || {}).filter(m => isMarkupOnActivePrancha(m));
  }

  function getMarkupVisualStatusKey(m) {
    if (!m) return 'not-started';
    if (m.linkedTag) {
      const sp = findSpoolByTag(m.linkedTag);
      if (sp) return getVisualStatusKey(sp);
    }
    if (m.status === 'installed') {
      const dt = extractDateYmd(m.statusDate || m.updatedAt);
      return dt === todayLocalStr() ? 'installed-today' : 'installed';
    }
    if (m.status === 'received') {
      const dt = extractDateYmd(m.statusDate || m.updatedAt);
      return dt === todayLocalStr() ? 'received-today' : 'received';
    }
    return m.status || 'not-started';
  }

  function getSpoolsList() {
    if (isAnySupportMode()) {
      return typeof spoolSupportDb !== 'undefined' && Array.isArray(spoolSupportDb) ? spoolSupportDb : [];
    }
    return typeof spoolDb !== 'undefined' && Array.isArray(spoolDb) ? spoolDb : [];
  }

  function getActiveDhEntry() {
    if (!catalog || !Array.isArray(catalog.dhs)) return null;
    return catalog.dhs.find(d => d.id === activeDhId) || catalog.dhs[0] || null;
  }

  function getActiveDhCode() {
    const entry = getActiveDhEntry();
    return entry?.dhCode || 'DH 04';
  }

  function getHiddenDocIds() {
    try {
      const arr = JSON.parse(localStorage.getItem(HIDDEN_DOCS_KEY) || '[]');
      return new Set(Array.isArray(arr) ? arr.map(String) : []);
    } catch (_) {
      return new Set();
    }
  }

  function hideDocId(docId) {
    const set = getHiddenDocIds();
    set.add(String(docId));
    safeLocalSet(HIDDEN_DOCS_KEY, JSON.stringify(Array.from(set)));
  }

  function getDocKindOverrides() {
    try {
      const obj = JSON.parse(localStorage.getItem(DOC_KIND_OVERRIDES_KEY) || '{}');
      return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {};
    } catch (_) {
      return {};
    }
  }

  function setDocKindOverride(docId, kind) {
    const obj = getDocKindOverrides();
    obj[String(docId)] = kind;
    safeLocalSet(DOC_KIND_OVERRIDES_KEY, JSON.stringify(obj));
  }

  function getDocNameOverrides() {
    try {
      const obj = JSON.parse(localStorage.getItem(DOC_NAME_OVERRIDES_KEY) || '{}');
      return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {};
    } catch (_) {
      return {};
    }
  }

  function setDocNameOverride(docId, newName) {
    const obj = getDocNameOverrides();
    obj[String(docId)] = {
      code: String(newName || '').trim(),
      updatedAt: new Date().toISOString()
    };
    safeLocalSet(DOC_NAME_OVERRIDES_KEY, JSON.stringify(obj));
  }

  function getAllManifestDocs(dhIdFilter = null) {
    const hidden = getHiddenDocIds();
    const overrides = getDocKindOverrides();
    const nameOverrides = getDocNameOverrides();
    const out = [];
    const entries = dhIdFilter
      ? [[dhIdFilter, manifests.get(dhIdFilter)]]
      : Array.from(manifests.entries());
    for (const [dhId, m] of entries) {
      if (!m) continue;
      const dhCode = m.dhCode || dhId.toUpperCase();
      const buckets = [
        ['prancha', m.pranchas],
        ['suporte', m.suportes],
        ['caderno', m.cadernos],
        ['caderno-suporte', m.cadernosSuporte]
      ];
      for (const [defaultKind, arr] of buckets) {
        if (!Array.isArray(arr)) continue;
        for (const item of arr) {
          if (!item || !item.id || hidden.has(String(item.id))) continue;
          const kind = overrides[String(item.id)] || defaultKind;
          const nameOv = nameOverrides[String(item.id)];
          const customCode = (typeof nameOv === 'string' ? nameOv : nameOv?.code) || '';
          out.push({
            ...item,
            code: customCode || item.code,
            title: customCode || item.title,
            customRenamed: Boolean(customCode),
            dhId,
            dhCode,
            kind,
            isManifest: true
          });
        }
      }
    }
    return out;
  }

  function getAllManagedDocs() {
    return [...getAllManifestDocs(), ...customDocs];
  }

  function getActiveManifest() {
    return manifests.get(activeDhId) || null;
  }

  function getPranchasList() {
    const base = getAllManifestDocs(activeDhId).filter(d => d.kind === 'prancha');
    const custom = customDocs.filter(d => d.kind === 'prancha' && d.dhId === activeDhId);
    return [...base, ...custom];
  }

  function getSuportesList() {
    const base = getAllManifestDocs(activeDhId).filter(d => d.kind === 'suporte');
    const custom = customDocs.filter(d => d.kind === 'suporte' && d.dhId === activeDhId);
    return [...base, ...custom];
  }

  function getActiveSheetList() {
    return isSupportMode() ? getSuportesList() : getPranchasList();
  }

  function stripCopySuffix(code) {
    return String(code || '').trim().replace(/(?:_|\s)*\(\d+\)\s*$/g, '').toUpperCase();
  }

  function getCadernosList() {
    if (isAnySupportMode()) {
      const base = getAllManifestDocs(activeDhId).filter(d => d.kind === 'caderno-suporte');
      const baseCodes = new Set(base.map(c => stripCopySuffix(c.code)));
      let custom = customDocs.filter(d => d.kind === 'caderno-suporte' && d.dhId === activeDhId);
      if (!custom.length && !base.length) {
        custom = customDocs.filter(d => d.kind === 'caderno-suporte');
      }
      custom = custom.filter(d => !baseCodes.has(stripCopySuffix(d.code)));
      return [...base, ...custom];
    }
    const base = getAllManifestDocs(activeDhId).filter(d => d.kind === 'caderno');
    const custom = customDocs.filter(d => d.kind === 'caderno' && d.dhId === activeDhId);
    return [...base, ...custom];
  }

  let spoolLookupIndexCache = null;

  function invalidateSpoolLookupIndex() {
    spoolLookupIndexCache = null;
  }

  function stripTagDecorations(raw) {
    return String(raw || '')
      .trim()
      .toUpperCase()
      .replace(/^(?:TAG|SPOOL|TUBO|SP)\s*[:#._-]?\s*/i, '')
      .replace(/\s*\([^)]*\)\s*$/g, '')
      .replace(/\s+/g, '');
  }

  function addIndexKey(map, key, item) {
    if (!key) return;
    let arr = map.get(key);
    if (!arr) {
      map.set(key, [item]);
    } else if (arr[arr.length - 1] !== item) {
      arr.push(item);
    }
  }

  function addNormalizedKeys(map, rawStr, item) {
    const n = normalizeTag(rawStr);
    if (n) {
      addIndexKey(map, n, item);
      if (n.startsWith('SP') && n.length > 2) addIndexKey(map, n.slice(2), item);
      const dashIdx = n.lastIndexOf('-');
      if (dashIdx > 0 && dashIdx < n.length - 1) addIndexKey(map, n.slice(dashIdx + 1), item);
      const slashIdx = n.lastIndexOf('/');
      if (slashIdx > 0 && slashIdx < n.length - 1) addIndexKey(map, n.slice(slashIdx + 1), item);
    }
    const clean = stripTagDecorations(rawStr);
    if (clean && clean !== n) {
      addIndexKey(map, clean, item);
      const dashIdx = clean.lastIndexOf('-');
      if (dashIdx > 0 && dashIdx < clean.length - 1) addIndexKey(map, clean.slice(dashIdx + 1), item);
      const slashIdx = clean.lastIndexOf('/');
      if (slashIdx > 0 && slashIdx < clean.length - 1) addIndexKey(map, clean.slice(slashIdx + 1), item);
    }
    const zeroMatch = clean.match(/^0+(\d{1,4})(#\d+)?$/);
    if (zeroMatch) {
      const noZero = `${zeroMatch[1]}${zeroMatch[2] || ''}`;
      if (noZero && noZero !== clean) addIndexKey(map, noZero, item);
    }
  }

  function getSpoolLookupIndex(list) {
    const rev = Number(window.__spoolIndexRev || 0);
    const now = Date.now();
    if (
      spoolLookupIndexCache
      && spoolLookupIndexCache.list === list
      && spoolLookupIndexCache.len === list.length
      && spoolLookupIndexCache.rev === rev
      && (now - spoolLookupIndexCache.builtAt) < 150
    ) {
      return spoolLookupIndexCache;
    }
    const byNormAll = new Map();
    const byNormNonChiller = new Map();
    const byUnitAndBase = new Map();
    const byUnitAll = new Map();
    const byNonChillerBase = new Map();

    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it || !it.number) continue;
      const unit = parseChillerUnitFromTag(it.number);
      addNormalizedKeys(byNormAll, it.number, it);
      const stripped = stripTagInstanceSuffix(it.number);
      const strippedNorm = normalizeTag(stripped);
      const strippedClean = stripTagDecorations(stripped);
      const strippedNoZero = /^0+\d{1,4}$/.test(strippedClean) ? strippedClean.replace(/^0+/, '') : '';

      if (unit) {
        addIndexKey(byUnitAll, unit, it);
        if (strippedNorm) addIndexKey(byUnitAndBase, `${unit}::${strippedNorm}`, it);
        if (strippedClean && strippedClean !== strippedNorm) addIndexKey(byUnitAndBase, `${unit}::${strippedClean}`, it);
        if (strippedNoZero) addIndexKey(byUnitAndBase, `${unit}::${strippedNoZero}`, it);
      } else {
        addNormalizedKeys(byNormNonChiller, it.number, it);
        if (strippedNorm) addIndexKey(byNonChillerBase, strippedNorm, it);
        if (strippedClean && strippedClean !== strippedNorm) addIndexKey(byNonChillerBase, strippedClean, it);
        if (strippedNoZero) addIndexKey(byNonChillerBase, strippedNoZero, it);
      }
    }

    spoolLookupIndexCache = {
      list,
      len: list.length,
      rev,
      builtAt: now,
      byNormAll,
      byNormNonChiller,
      byUnitAndBase,
      byUnitAll,
      byNonChillerBase
    };
    return spoolLookupIndexCache;
  }

  function lookupByIndexKey(map, targetNorm) {
    if (!targetNorm) return [];
    const direct = map.get(targetNorm);
    const zm = targetNorm.match(/^0+(\d{1,4})(#\d+)?$/);
    if (zm) {
      const noZero = map.get(`${zm[1]}${zm[2] || ''}`);
      if (direct && noZero && direct !== noZero) {
        const merged = direct.slice();
        for (let i = 0; i < noZero.length; i++) {
          if (!merged.includes(noZero[i])) merged.push(noZero[i]);
        }
        return merged;
      }
      return direct || noZero || [];
    }
    return direct || [];
  }

  function findSpoolByTag(tag, dhCode = getActiveDhCode(), opts = null) {
    if (isValveTagCode(tag)) {
      const vm = findValveStatusRecord(tag);
      if (!vm) return null;
      return {
        id: vm.id,
        number: vm.tag || String(tag).trim(),
        dh: typeof normalizeDh === 'function' ? normalizeDh(dhCode) : dhCode,
        area: 'valvulas',
        sectorName: isCopyMode() ? 'Cópia Isolada (Válvulas)' : 'Planta Executiva (Válvulas)',
        status: vm.status || 'not-started',
        installedDate: vm.installedDate || '',
        receivedDate: vm.receivedDate || '',
        statusDate: vm.statusDate || '',
        updatedAt: vm.updatedAt || '',
        isValveVisualOnly: true,
        isCopyOnly: isCopyMode()
      };
    }
    if (isCopyMode()) {
      const rec = findCopyTagRecord(tag);
      if (!rec) return null;
      const copy = getActiveCopy();
      return {
        id: 'copy_tag_' + getCopyTagKey(tag),
        number: rec.tag || String(tag).trim(),
        dh: copy?.dhCode || dhCode,
        area: copy?.pranchaArea || 'Cópia Isolada',
        sectorName: `Cópia: ${copy?.name || 'Rascunho'}`,
        status: rec.status || 'not-started',
        installedDate: rec.installedDate || '',
        receivedDate: rec.receivedDate || '',
        statusDate: rec.statusDate || '',
        updatedAt: rec.updatedAt || '',
        notes: rec.notes || '',
        isCopyOnly: true
      };
    }
    const effectiveTag = opts?.raw ? String(tag || '').trim() : resolveScopedTag(tag, opts?.unitId);
    const norm = normalizeTag(effectiveTag);
    if (!norm) return null;
    const list = getSpoolsList();
    const idx = getSpoolLookupIndex(list);
    const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhCode) : dhCode;
    const isChillerScoped = Boolean(parseChillerUnitFromTag(effectiveTag));
    const sectorHint = opts?.sectorHint || (!isChillerScoped ? (pranchaTagSectorHintMap.get(norm) || '') : '');

    const pickBest = (candidates, seqNum = null) => {
      if (!candidates || !candidates.length) return null;
      const sameDhList = dhNorm
        ? candidates.filter(it => (typeof normalizeDh === 'function' ? normalizeDh(it.dh) : it.dh) === dhNorm)
        : candidates;
      if (!sameDhList.length) return null;
      let pool = sameDhList;
      if (sectorHint && pool.length > 1) {
        const sameSector = pool.filter(it => it.area === sectorHint);
        if (sameSector.length) {
          pool = sameSector;
        } else if (sectorHint === 'fw-a' || sectorHint === 'fw-b') {
          const fwOnly = pool.filter(it => it.area === 'fw-a' || it.area === 'fw-b');
          if (fwOnly.length) pool = fwOnly;
        }
      } else if (!sectorHint && pool.length > 1 && pranchaIsFanWallSheet) {
        const fwOnly = pool.filter(it => it.area === 'fw-a' || it.area === 'fw-b');
        if (fwOnly.length) pool = fwOnly;
      }
      if (pool.length === 1) return pool[0];
      if (seqNum && pool.length >= seqNum) {
        const byPart = pool.find(it => {
          const p = String(it.part || it.seq || '').trim();
          const pm = p.match(/(\d+)/);
          return pm && parseInt(pm[1], 10) === seqNum;
        });
        if (byPart) return byPart;
        // Ordenação determinística e estável (sem ordenar por status) para que a instância #N
        // permaneça vinculada ao mesmo spool mesmo após mudar de status (evita "sumir" a marcação).
        const ordered = pool.slice().sort((a, b) => {
          const pa = String(a.part || a.seq || '').trim().match(/(\d+)/);
          const pb = String(b.part || b.seq || '').trim().match(/(\d+)/);
          if (pa && pb) {
            const dp = parseInt(pa[1], 10) - parseInt(pb[1], 10);
            if (dp !== 0) return dp;
          }
          return String(a.id || '').localeCompare(String(b.id || ''));
        });
        return ordered[seqNum - 1];
      }
      const rank = { installed: 5, received: 4, rejected: 3, returned: 2, 'not-started': 1 };
      return pool.slice().sort((a, b) => {
        // Prioriza registros já movimentados (com status ativo ou reset explícito) sobre pendentes intocados,
        // e entre eles prevalece o atualizado mais recentemente (permite voltar de Instalado para Recebido/Pendente!)
        const aTouched = (a.status && a.status !== 'not-started') || Boolean(a.statusResetAt) ? 1 : 0;
        const bTouched = (b.status && b.status !== 'not-started') || Boolean(b.statusResetAt) ? 1 : 0;
        if (bTouched !== aTouched) return bTouched - aTouched;
        const du = String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
        if (du !== 0) return du;
        return (rank[b.status] || 0) - (rank[a.status] || 0);
      })[0];
    };

    const pickDeterministicSlot = (candidates, seqNum) => {
      if (!candidates || !candidates.length || !seqNum || seqNum < 1) return null;
      const sameDhList = dhNorm
        ? candidates.filter(it => (typeof normalizeDh === 'function' ? normalizeDh(it.dh) : it.dh) === dhNorm)
        : candidates;
      if (!sameDhList.length) return null;
      let pool = sameDhList;
      if (sectorHint && pool.length > 1) {
        const sameSector = pool.filter(it => it.area === sectorHint);
        if (sameSector.length) {
          pool = sameSector;
        } else if (sectorHint === 'fw-a' || sectorHint === 'fw-b') {
          const fwOnly = pool.filter(it => it.area === 'fw-a' || it.area === 'fw-b');
          if (fwOnly.length) pool = fwOnly;
        }
      } else if (!sectorHint && pool.length > 1 && pranchaIsFanWallSheet) {
        const fwOnly = pool.filter(it => it.area === 'fw-a' || it.area === 'fw-b');
        if (fwOnly.length) pool = fwOnly;
      }
      if (pool.length < seqNum) return null;
      const byPart = pool.find(it => {
        const p = String(it.part || it.seq || '').trim();
        const pm = p.match(/(\d+)/);
        return pm && parseInt(pm[1], 10) === seqNum;
      });
      if (byPart) return byPart;
      const ordered = pool.slice().sort((a, b) => {
        const pa = String(a.part || a.seq || '').trim().match(/(\d+)/);
        const pb = String(b.part || b.seq || '').trim().match(/(\d+)/);
        if (pa && pb) {
          const dp = parseInt(pa[1], 10) - parseInt(pb[1], 10);
          if (dp !== 0) return dp;
        }
        return String(a.id || '').localeCompare(String(b.id || ''));
      });
      return ordered[seqNum - 1] || null;
    };

    // 1) Busca exata O(1) (ex.: "1705 #1", "8004 #1-CH-4-4.6-1", "SP-1205", "0305", "ST-0138 #12")
    const exact = lookupByIndexKey(isChillerScoped ? idx.byNormAll : idx.byNormNonChiller, norm);
    const exactBest = exact.length ? pickBest(exact) : null;
    // Em modo Suportes, cada ocorrência numerada (#1, #2...) é independente, mas faz ponte segura
    // entre "ST-XXXX" (sem #1) e "ST-XXXX #1" para evitar duplicatas entre prancha e caderno.
    if (isAnySupportMode()) {
      if (exactBest) return exactBest;
      const supInstMatch = String(effectiveTag || '').trim().match(/^(.+?)\s*#(\d+)$/);
      if (supInstMatch && parseInt(supInstMatch[2], 10) === 1) {
        const bareNorm = normalizeTag(supInstMatch[1]);
        const bareHits = bareNorm ? lookupByIndexKey(idx.byNormNonChiller, bareNorm) : [];
        if (bareHits.length) return pickBest(bareHits);
      } else if (!supInstMatch) {
        const firstNorm = normalizeTag(`${effectiveTag} #1`);
        const firstHits = firstNorm ? lookupByIndexKey(idx.byNormNonChiller, firstNorm) : [];
        if (firstHits.length) return pickBest(firstHits);
      }
      return null;
    }
    if (opts?.exactOnly) {
      return exactBest;
    }
    // Se já existe registro exato para esta TAG (incluindo ocorrências "#1", "#2" ou Chiller),
    // ele é autoritativo — mesmo quando está "not-started" (Pendente)! Nunca pode herdar status de outro "#N".
    if (exactBest && isChillerScoped) {
      return exactBest;
    }

    // 2) Fallbacks O(1) para TAGs com sufixo de Chiller (somente quando não há registro exato ainda)
    if (!opts?.exactOnly && isChillerScoped) {
      const chillerUnit = parseChillerUnitFromTag(effectiveTag);
      const unitObj = chillerUnit ? getChillerUnitById(chillerUnit, activeDhId) : null;
      const unitLabelNorm = unitObj ? normalizeTag(unitObj.label) : '';
      const unitIdNorm = normalizeTag(chillerUnit);
      const rawWithoutUnit = effectiveTag
        .replace(new RegExp('\\s*-\\s*' + String(chillerUnit || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i'), '')
        .trim();
      const instMatch = rawWithoutUnit.match(/^(.+?)\s*#(\d+)$/);
      const baseTagOnly = instMatch ? instMatch[1].trim() : rawWithoutUnit;
      const baseNormOnly = normalizeTag(baseTagOnly);
      const seqNum = instMatch ? parseInt(instMatch[2], 10) : null;

      if (baseNormOnly && chillerUnit) {
        const unitBasePool = idx.byUnitAndBase.get(`${chillerUnit}::${baseNormOnly}`)
          || (/^0+\d{1,4}$/.test(baseNormOnly) ? idx.byUnitAndBase.get(`${chillerUnit}::${baseNormOnly.replace(/^0+/, '')}`) : null)
          || [];

        // 2a) Mesmo Chiller sem "#N" (ex.: lista tem "8006-CH-4-4.6-1" e prancha tem "8006 #1"):
        // usa slot determinístico para que "#2" nunca compartilhe o registro único de "#1".
        if (instMatch) {
          const scopedBaseNorm = normalizeTag(formatScopedChillerTag(baseTagOnly, chillerUnit));
          const sameUnitBase = lookupByIndexKey(idx.byNormAll, scopedBaseNorm);
          const sameUnitBest = pickDeterministicSlot(sameUnitBase, seqNum);
          if (sameUnitBest) return sameUnitBest;
        }

        // 2b) Mesmo Chiller com "#N" apenas quando a TAG na prancha NÃO tem "#N" (ocorrência única na prancha)
        if (!instMatch && unitBasePool.length) {
          const sameUnitInstBest = pickBest(unitBasePool);
          if (sameUnitInstBest) return sameUnitInstBest;
        }

        const nonChillerPool = lookupByIndexKey(idx.byNonChillerBase, baseNormOnly);

        // 2c) Spool sem sufixo "-CH-..." na TAG, mas cuja subárea identifica este Chiller
        if (nonChillerPool.length) {
          const bySubArea = nonChillerPool.filter(it => {
            const subN = normalizeTag(it.subArea);
            return Boolean(subN && ((unitLabelNorm && subN === unitLabelNorm) || (unitIdNorm && subN.includes(unitIdNorm))));
          });
          const bySubAreaBest = seqNum ? pickDeterministicSlot(bySubArea, seqNum) : pickBest(bySubArea);
          if (bySubAreaBest) return bySubAreaBest;

          // 2d) Spool genérico sem sufixo "-CH-..." apenas se este Chiller ainda não controla a TAG separadamente
          if (!unitBasePool.length) {
            const cfg = getChillerConfig(activeDhId);
            const otherUnitNorms = (cfg?.units || [])
              .filter(u => u && u.id && u.id.toUpperCase() !== chillerUnit)
              .flatMap(u => [normalizeTag(u.label), normalizeTag(u.id)])
              .filter(Boolean);
            const genericBare = nonChillerPool.filter(it => {
              if (!it.status || it.status === 'not-started') return false;
              const subN = normalizeTag(it.subArea);
              if (subN && otherUnitNorms.some(other => subN === other || subN.includes(other))) return false;
              return true;
            });
            const genericBest = seqNum ? pickDeterministicSlot(genericBare, seqNum) : pickBest(genericBare);
            if (genericBest) return genericBest;
          }
        }
      }
      return null;
    }

    // 3) Fallback O(1) para pranchas sem Chiller (Fan Walls / Cobertura / Super Core / Planta + Corte)
    if (!opts?.exactOnly && !isChillerScoped) {
      const filterPoolForSheet = (candidates) => {
        if (!candidates || !candidates.length) return [];
        const sameDh = dhNorm
          ? candidates.filter(it => (typeof normalizeDh === 'function' ? normalizeDh(it.dh) : it.dh) === dhNorm)
          : candidates;
        if (!sameDh.length) return [];
        let pool = sameDh;
        if (sectorHint && pool.length > 1) {
          const sameSector = pool.filter(it => it.area === sectorHint);
          if (sameSector.length) {
            pool = sameSector;
          } else if (sectorHint === 'fw-a' || sectorHint === 'fw-b') {
            const fwOnly = pool.filter(it => it.area === 'fw-a' || it.area === 'fw-b');
            if (fwOnly.length) pool = fwOnly;
          }
        } else if (!sectorHint && pool.length > 1 && pranchaIsFanWallSheet) {
          const fwOnly = pool.filter(it => it.area === 'fw-a' || it.area === 'fw-b');
          if (fwOnly.length) pool = fwOnly;
        }
        return pool;
      };

      const isUnanimousActiveStatus = (pool) => {
        if (!pool || !pool.length) return false;
        const firstStatus = pool[0]?.status || 'not-started';
        if (firstStatus !== 'installed' && firstStatus !== 'received') return false;
        return pool.every(it => (it?.status || 'not-started') === firstStatus);
      };

      const instMatch = effectiveTag.match(/^(.+?)\s*#(\d+)$/);
      const baseNorm = instMatch ? normalizeTag(instMatch[1]) : norm;
      const seqNum = instMatch ? parseInt(instMatch[2], 10) : null;

      // 3a) TAG numerada individualmente ("0301 #1", "0301 #2", ...):
      // cada ocorrência física é independente quando parcial — mas se 100% dos registros da Lista
      // para essa TAG/setor estiverem Instalados (ex.: Fan Wall Planta + Corte com mais ocorrências no PDF),
      // todas as vistas da prancha refletem o status unânime da Lista!
      if (instMatch) {
        if (exactBest) return exactBest;
        const directBase = baseNorm ? lookupByIndexKey(idx.byNormNonChiller, baseNorm) : [];
        const slotItem = pickDeterministicSlot(directBase, seqNum);
        if (slotItem) return slotItem;

        // Se o PDF tem mais ocorrências que linhas na Lista (ex.: Planta + Corte no Fan Wall),
        // propaga somente quando TODOS os registros base desse DH/setor estão no mesmo status ativo (100%)
        if (!opts?.forWrite) {
          const directPool = filterPoolForSheet(directBase);
          if (directPool.length && isUnanimousActiveStatus(directPool)) {
            return pickBest(directPool);
          }
          const allBase = baseNorm ? lookupByIndexKey(idx.byNonChillerBase, baseNorm) : [];
          const allPool = filterPoolForSheet(allBase);
          if (allPool.length >= 2 && isUnanimousActiveStatus(allPool)) {
            return pickBest(allPool);
          }
        }
        return null;
      }

      // 3b) TAG única na prancha (sem "#N"): retorna exato se existir; só recorre a instâncias "#N" se não houver exato
      if (exactBest) return exactBest;
      if (baseNorm) {
        const allBase = lookupByIndexKey(idx.byNonChillerBase, baseNorm);
        if (allBase.length) {
          const baseBest = pickBest(allBase);
          if (baseBest) return baseBest;
        }
      }
    }
    return exactBest;
  }

  function resolveUniversalSector(rawAreaName = '', docObj = null) {
    const cleanRaw = String(rawAreaName || '').trim();
    const safeSubArea = (sectorName) => {
      const sanitized = typeof window.spoolSanitizeSubArea === 'function'
        ? window.spoolSanitizeSubArea(cleanRaw)
        : (/^(?:t[eé]rreo|cobertura)\s*[·—-]/i.test(cleanRaw)
          || /corredor\s*ger\.?\s*(?:\||rmu)|fan\s*walls?\s*\d|planta\s+executiva|fechamentos\s+t[íi]picos|cortes\s+l\d|anel\s+principal\s*\+|by\s*pass\s*\d|projeto\s+hidr[aá]ulico|caderno\s+de\s+|prancha\s+de\s+|enviado\s+pelo\s+usu/i.test(cleanRaw)
          ? ''
          : cleanRaw);
      return sanitized && sanitized !== sectorName ? sanitized : '';
    };
    if (docObj) {
      const classified = classifySpoolSectorFromDoc(docObj, cleanRaw);
      if (classified && classified.area) {
        const sectorName = classified.sectorName || classified.area;
        return {
          area: classified.area,
          sectorName,
          subArea: classified.subArea || safeSubArea(sectorName)
        };
      }
    }
    if (typeof window.spoolResolveCanonicalSector === 'function') {
      const resolved = window.spoolResolveCanonicalSector(cleanRaw, cleanRaw);
      if (resolved && resolved.id) {
        const sectorName = resolved.name || resolved.id;
        return {
          area: resolved.id,
          sectorName,
          subArea: safeSubArea(sectorName)
        };
      }
    }
    const norm = typeof normalizeSector === 'function' ? normalizeSector(cleanRaw) : cleanRaw;
    return {
      area: norm || 'cag',
      sectorName: cleanRaw || 'CAG',
      subArea: ''
    };
  }

  function ensureSpoolForTag(tag, areaName = '', dhCode = getActiveDhCode(), opts = null) {
    const effectiveTag = opts?.raw ? String(tag || '').trim() : resolveScopedTag(tag, opts?.unitId);
    const isChillerScoped = Boolean(parseChillerUnitFromTag(effectiveTag));
    const hasInstanceSuffix = /#\d+\s*$/.test(effectiveTag);
    // Para Chillers e Suportes mantém cada unidade/ocorrência (#1, #2...) isolada (exactOnly);
    // para ocorrências numeradas (#1, #2...) em pranchas normais, só reutiliza registro base quando há slot dedicado 1-para-1 (forWrite: true),
    // evitando alterar um registro compartilhado por várias ocorrências da prancha!
    let existing = findSpoolByTag(effectiveTag, dhCode, { raw: true, exactOnly: isChillerScoped || isAnySupportMode(), forWrite: true });
    if (existing && hasInstanceSuffix && !isChillerScoped && !isAnySupportMode()) {
      const exactMatch = findSpoolByTag(effectiveTag, dhCode, { raw: true, exactOnly: true });
      if (!exactMatch) {
        // Se só existe 1 registro base sem "#N" para várias ocorrências na prancha, cria instância individual "#N"
        // para que mudar 1 tubo no projeto nunca altere todos os outros!
        const list = getSpoolsList();
        const idx = getSpoolLookupIndex(list);
        const baseNorm = normalizeTag(stripTagInstanceSuffix(effectiveTag));
        const bareMatches = baseNorm ? lookupByIndexKey(idx.byNormNonChiller, baseNorm) : [];
        if (bareMatches.length <= 1) {
          existing = null;
        }
      }
    }
    if (existing) return existing;
    const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhCode) : dhCode;
    const curDoc = (typeof getActiveSheetList === 'function' ? getActiveSheetList().find(p => p.id === activePranchaId) : null)
      || (typeof getActiveCadernoList === 'function' ? getActiveCadernoList().find(c => c.id === activeCadernoId) : null)
      || null;

    if (isAnySupportMode()) {
      if (typeof spoolSupportDb === 'undefined' || !Array.isArray(spoolSupportDb)) return null;
      const loc = typeof window.spoolClassifySupportLocation === 'function'
        ? window.spoolClassifySupportLocation(areaName || '', curDoc?.code || '', curDoc?.area || '')
        : resolveUniversalSector(areaName || curDoc?.area || 'Suportes', curDoc);
      const newSup = {
        id: 'support-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
        kind: 'support',
        number: String(effectiveTag).trim(),
        dh: dhNorm,
        area: loc.area,
        sectorName: loc.sectorName,
        subArea: loc.subArea || '',
        supportType: 'fixed',
        status: 'not-started',
        notes: `Cadastrado via Prancha de Suportes (${dhNorm})`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      spoolSupportDb.push(newSup);
      invalidateSpoolLookupIndex();
      if (!opts?.skipSave && typeof spoolSaveAuxiliary === 'function') spoolSaveAuxiliary();
      return newSup;
    }

    if (typeof spoolDb === 'undefined' || !Array.isArray(spoolDb)) return null;
    const unitId = parseChillerUnitFromTag(effectiveTag);
    const unitObj = unitId ? getChillerUnitById(unitId, activeDhId) : null;
    const loc = unitObj
      ? { area: 'cag', sectorName: 'CAG', subArea: unitObj.label }
      : resolveUniversalSector(areaName || curDoc?.area || '', curDoc);
    const baseTag = stripTagInstanceSuffix(effectiveTag);
    const baseSpool = baseTag && baseTag !== String(effectiveTag).trim() ? findSpoolByTag(baseTag, dhCode, { raw: true }) : null;
    const newItem = {
      id: 'sp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      number: String(effectiveTag).trim(),
      part: baseSpool?.part || '',
      dh: dhNorm,
      area: loc.area,
      sectorName: loc.sectorName,
      subArea: loc.subArea || '',
      diameter: baseSpool?.diameter || '',
      lengthMeters: baseSpool?.lengthMeters ?? null,
      type: baseSpool?.type || undefined,
      cadernoPage: baseSpool?.cadernoPage || undefined,
      status: 'not-started',
      notes: unitObj
        ? `${unitObj.label} (${unitObj.id}) · TAG típica ${baseTag} · ${curDoc?.code || 'Prancha Típica'} (${dhNorm})`
        : (baseSpool ? `Instância individual da TAG ${baseTag} · Prancha (${dhNorm})` : `Cadastrado via Prancha (${dhNorm})`),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    spoolDb.push(newItem);
    invalidateSpoolLookupIndex();
    if (!opts?.skipSave && typeof spoolSaveAll === 'function') spoolSaveAll(spoolDb);
    return newItem;
  }

  function applyStatusToTag(tag, newStatus, areaName = '') {
    if (isCopyMode()) {
      applyCopyTagStatus(tag, newStatus);
      return;
    }
    // Válvulas (VBO/VEF/...) são marcadas apenas visualmente na prancha e sincronizadas via prancha_markups_v1,
    // sem entrar na Lista de Spools nem no Mapa por Setor.
    if (!isAnySupportMode() && isValveTagCode(tag)) {
      const isPrevInstalled = newStatus === 'installed-prev';
      const isTodayInstalled = newStatus === 'installed-today';
      const isTodayReceived = newStatus === 'received-today';
      const isPrevReceived = newStatus === 'received';
      const dbStatus = (isPrevInstalled || isTodayInstalled)
        ? 'installed'
        : (isTodayReceived || isPrevReceived)
          ? 'received'
          : newStatus;
      const targetDate = (isPrevInstalled || isPrevReceived) ? yesterdayLocalStr() : todayLocalStr();
      const now = new Date().toISOString();
      const vKey = getValveMarkupKey(tag);
      const prev = markupsMap[vKey];
      markupsMap[vKey] = {
        id: vKey,
        kind: 'valve-status',
        pranchaKey: getActivePranchaKey(),
        tag: String(tag).trim(),
        status: dbStatus,
        statusDate: (dbStatus === 'installed' || dbStatus === 'received') ? targetDate : '',
        installedDate: dbStatus === 'installed' ? targetDate : '',
        receivedDate: dbStatus === 'received' ? targetDate : (dbStatus === 'installed' ? (prev?.receivedDate || targetDate) : ''),
        updatedAt: now,
        updatedBy: window.currentUser?.name || 'Operador'
      };
      scheduleMarkupsSync();
      refreshSpoolVisuals();
      return;
    }

    const item = ensureSpoolForTag(tag, areaName);
    if (!item) {
      if (typeof toast === 'function') toast('Não foi possível acessar o controle.', true);
      return;
    }
    const isPrevInstalled = newStatus === 'installed-prev';
    const isTodayInstalled = newStatus === 'installed-today';
    const isTodayReceived = newStatus === 'received-today';
    const isPrevReceived = newStatus === 'received';
    const dbStatus = (isPrevInstalled || isTodayInstalled)
      ? 'installed'
      : (isTodayReceived || isPrevReceived)
        ? 'received'
        : newStatus;
    const targetDate = (isPrevInstalled || isPrevReceived) ? yesterdayLocalStr() : todayLocalStr();

    if (isAnySupportMode()) {
      const now = new Date().toISOString();
      item.status = dbStatus;
      item.updatedAt = now;
      if (dbStatus === 'installed') {
        item.installedDate = targetDate;
        item.installedAt = now;
        item.statusDate = targetDate;
        delete item.statusResetAt;
      } else if (dbStatus === 'received') {
        item.receivedDate = targetDate;
        item.receivedAt = now;
        item.installedDate = '';
        item.statusDate = targetDate;
        delete item.statusResetAt;
      } else if (dbStatus === 'not-started') {
        item.installedDate = '';
        item.receivedDate = '';
        item.statusDate = '';
        item.statusResetAt = now;
      } else {
        delete item.statusResetAt;
      }
      invalidateSpoolLookupIndex();
      if (typeof spoolSaveAuxiliary === 'function') spoolSaveAuxiliary();
      if (typeof renderSpools === 'function') renderSpools();
      refreshSpoolVisuals();
      return;
    }

    if (newStatus === 'rejected') {
      if (typeof spoolPromptRejectItem === 'function') spoolPromptRejectItem(item.id);
      return;
    }
    if (newStatus === 'returned') {
      if (typeof spoolPromptReturnItem === 'function') spoolPromptReturnItem(item.id);
      return;
    }

    // Garante que o objeto encontrado tenha ID único em spoolDb (evita colisão de IDs importados
    // fazer spoolSetItemStatus alterar outro spool enquanto o clicado permanece com o status antigo!)
    if (typeof spoolDb !== 'undefined' && Array.isArray(spoolDb)) {
      const hasDupId = !item.id || spoolDb.some(s => s !== item && s.id === item.id);
      if (hasDupId) {
        item.id = 'sp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
      }
    }

    if (typeof spoolSetItemStatus === 'function') {
      spoolSetItemStatus(item.id, dbStatus);
    } else {
      item.status = dbStatus;
      item.updatedAt = new Date().toISOString();
    }
    const liveItem = (typeof spoolDb !== 'undefined' && Array.isArray(spoolDb))
      ? (spoolDb.includes(item) ? item : (spoolDb.find(s => s.id === item.id) || item))
      : item;
    if (liveItem.status !== dbStatus) {
      liveItem.status = dbStatus;
      liveItem.updatedAt = new Date().toISOString();
    }
    if (dbStatus === 'installed') {
      liveItem.installedDate = targetDate;
      liveItem.statusDate = targetDate;
      liveItem.updatedAt = new Date().toISOString();
      if (isPrevInstalled && liveItem.receivedDate === todayLocalStr()) {
        liveItem.receivedDate = targetDate;
      }
      if (typeof spoolSaveAll === 'function' && typeof spoolDb !== 'undefined') spoolSaveAll(spoolDb, { syncDelayMs: 150 });
      if (typeof spoolFlushPendingItemEvents === 'function') spoolFlushPendingItemEvents().catch(() => false);
      if (typeof renderSpools === 'function') renderSpools();
    } else if (dbStatus === 'received') {
      liveItem.receivedDate = targetDate;
      liveItem.statusDate = targetDate;
      liveItem.updatedAt = new Date().toISOString();
      if (typeof spoolSaveAll === 'function' && typeof spoolDb !== 'undefined') spoolSaveAll(spoolDb, { syncDelayMs: 150 });
      if (typeof spoolFlushPendingItemEvents === 'function') spoolFlushPendingItemEvents().catch(() => false);
      if (typeof renderSpools === 'function') renderSpools();
    } else {
      liveItem.statusDate = '';
      if (typeof spoolSaveAll === 'function' && typeof spoolDb !== 'undefined') spoolSaveAll(spoolDb, { syncDelayMs: 150 });
      if (typeof spoolFlushPendingItemEvents === 'function') spoolFlushPendingItemEvents().catch(() => false);
    }
    // Se já houver marcação manual de tubo vinculada a esta TAG, sincroniza o status dela (sem traçar tubos automaticamente)
    if (activeMode === 'pranchas') {
      const tk = normalizeTag(tag);
      const tkScoped = normalizeTag(resolveScopedTag(tag));
      let changed = false;
      Object.values(markupsMap).forEach(m => {
        const mkTag = normalizeTag(m.linkedTag);
        if (isMarkupOnActivePrancha(m) && m.kind === 'pipe' && mkTag && (mkTag === tk || mkTag === tkScoped)) {
          if (dbStatus === 'not-started') {
            m.deleted = true;
          } else {
            m.status = dbStatus;
            m.statusDate = targetDate;
          }
          m.updatedAt = new Date().toISOString();
          changed = true;
        }
      });
      if (changed) scheduleMarkupsSync();
    }
    invalidateSpoolLookupIndex();
    refreshSpoolVisuals();
  }

  function extractDocGroupKey(code) {
    // Extrai chave compartilhada entre prancha DE-SUP-PC13124-0803-3.04 e caderno DF-SUP-PC13124-0803-3.04
    const m = String(code || '').toUpperCase().match(/(\d{4}-\d\.\d{2})/);
    return m ? m[1] : '';
  }

  function getAllSupportCadernosPrioritized(preferredPrancha = null) {
    const all = [];
    const seen = new Set();
    const pushUnique = (c, dhIdFallback = activeDhId) => {
      if (!c || !c.id || seen.has(c.id)) return;
      seen.add(c.id);
      all.push({ ...c, dhId: c.dhId || dhIdFallback });
    };

    const curManifest = getActiveManifest();
    // 1) Cadernos de suportes enviados pelo usuário (mais recentes primeiro)
    const customSupCads = customDocs.filter(d => {
      const nm = String(d.code || d.file || '');
      return d.kind === 'caderno-suporte'
        || (d.kind === 'suporte' && (d.pages > 1 || /df[\s_-]*sup|caderno/i.test(nm)))
        || (d.kind === 'caderno' && /df[\s_-]*sup|suport/i.test(nm))
        || (d.kind === 'prancha' && d.pages > 1 && /df[\s_-]*sup|suport/i.test(nm));
    });
    [...customSupCads].reverse().forEach(c => {
      if ((c.dhId || activeDhId) === activeDhId) pushUnique(c, c.dhId || activeDhId);
    });
    (Array.isArray(curManifest?.cadernosSuporte) ? curManifest.cadernosSuporte : []).forEach(c => pushUnique(c, activeDhId));
    [...customSupCads].reverse().forEach(c => {
      if ((c.dhId || activeDhId) !== activeDhId) pushUnique(c, c.dhId || activeDhId);
    });
    for (const [dhId, m] of manifests.entries()) {
      if (dhId === activeDhId) continue;
      (Array.isArray(m?.cadernosSuporte) ? m.cadernosSuporte : []).forEach(c => pushUnique(c, dhId));
    }

    const prefKey = extractDocGroupKey(preferredPrancha?.code || '');
    const prefDh = preferredPrancha?.dhId || activeDhId;
    return all.sort((a, b) => {
      const aMatch = prefKey && extractDocGroupKey(a.code) === prefKey ? 2 : 0;
      const bMatch = prefKey && extractDocGroupKey(b.code) === prefKey ? 2 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      const aDh = a.dhId === prefDh ? 1 : 0;
      const bDh = b.dhId === prefDh ? 1 : 0;
      return bDh - aDh;
    });
  }

  function getAllSpoolCadernosPrioritized(preferredPrancha = null, tag = '') {
    const all = [];
    const seen = new Set();
    const pushUnique = (c, dhIdFallback = activeDhId, isCustom = false) => {
      if (!c || !c.id || seen.has(c.id)) return;
      seen.add(c.id);
      all.push({ ...c, dhId: c.dhId || dhIdFallback, _isCustom: isCustom });
    };

    // 1) Cadernos enviados pelo usuário (ativos primeiro, mais recentes primeiro — inclui revisões (002), etc.)
    const customCads = customDocs.filter(d =>
      d.kind === 'caderno'
      || (d.kind === 'prancha' && (d.pages > 1 || /caderno|-021\d-/i.test(String(d.code || d.file || ''))))
    );
    [...customCads].reverse().forEach(c => {
      if ((c.dhId || activeDhId) === activeDhId) pushUnique(c, c.dhId || activeDhId, true);
    });
    // 2) Cadernos do manifest do DH ativo
    getAllManifestDocs(activeDhId)
      .filter(d => d.kind === 'caderno')
      .forEach(c => pushUnique(c, activeDhId, false));
    // 3) Cadernos enviados em outros DHs (fallback caso o usuário tenha subido sob outro DH)
    [...customCads].reverse().forEach(c => {
      if ((c.dhId || activeDhId) !== activeDhId) pushUnique(c, c.dhId || activeDhId, true);
    });
    // 4) Cadernos de outros manifests carregados
    for (const [dhId] of manifests.entries()) {
      if (dhId === activeDhId) continue;
      getAllManifestDocs(dhId)
        .filter(d => d.kind === 'caderno')
        .forEach(c => pushUnique(c, dhId, false));
    }

    const prefCode = String(preferredPrancha?.code || '').toUpperCase();
    const prefDh = preferredPrancha?.dhId || activeDhId;
    const prefGroup = extractDocGroupKey(prefCode); // ex: 0201-3.04
    const prefPavSuffix = (prefCode.match(/(\d\.\d{2})/) || [])[1] || '';
    const prefCopySuffix = (prefCode.match(/(\(\d+\))\s*$/) || [])[1] || '';
    const numTag = parseInt(stripTagInstanceSuffix(tag).replace(/\D/g, ''), 10);

    const scoreCad = (c) => {
      let sc = 0;
      const cCode = String(c.code || '').toUpperCase();
      if (c.kind === 'caderno') sc += 10;
      if (c.dhId === prefDh) sc += 8;
      if (Number.isFinite(numTag) && Array.isArray(c.tagRanges) && !revOverrides.has(String(c.id))) {
        if (c.tagRanges.some(([min, max]) => numTag >= min && numTag <= max)) sc += 25;
      }
      if (preferredPrancha?.cadernoId && c.id === preferredPrancha.cadernoId) sc += 15;
      if (prefCopySuffix && cCode.includes(prefCopySuffix)) sc += 20;
      if (c._isCustom) sc += 12;
      if (prefGroup && extractDocGroupKey(cCode) === prefGroup) sc += 10;
      if (prefPavSuffix && cCode.includes(prefPavSuffix)) sc += 6;
      return sc;
    };

    return all.sort((a, b) => scoreCad(b) - scoreCad(a));
  }

  function clearSpoolCadernoCaches() {
    spoolInfoCache.clear();
    spoolCadernoIndexedKeys.clear();
    spoolLookupInFlight.clear();
    supportInfoCache.clear();
    supportCadernoIndexedKeys.clear();
    supportLookupInFlight.clear();
    cadernoTagIndexCache.clear();
  }

  function findCadernoForTag(tag) {
    const cadernos = getCadernosList();
    if (isAnySupportMode()) {
      const baseCode = normalizeSupportCode(String(tag || '').replace(/\s*#\d+$/, ''));
      const curPrancha = getActiveSheetList().find(p => p.id === activePranchaId) || null;
      const prioritized = getAllSupportCadernosPrioritized(curPrancha);
      if (!prioritized.length) return cadernos[0] || null;
      const cached = supportInfoCache.get(baseCode);
      if (cached?.cadernoId) {
        const exact = prioritized.find(c => c.id === cached.cadernoId);
        if (exact) return exact;
      }
      return prioritized[0];
    }
    if (!cadernos.length) return null;
    const num = parseInt(stripTagInstanceSuffix(tag).replace(/\D/g, ''), 10);
    if (Number.isFinite(num)) {
      const match = cadernos.find(c =>
        Array.isArray(c.tagRanges) && c.tagRanges.some(([min, max]) => num >= min && num <= max)
      );
      if (match) return match;
    }
    const curPrancha = getPranchasList().find(p => p.id === activePranchaId);
    if (curPrancha?.cadernoId) {
      return cadernos.find(c => c.id === curPrancha.cadernoId) || cadernos[0];
    }
    return cadernos[0];
  }

  function findPranchaForTag(tag) {
    const num = parseInt(stripTagInstanceSuffix(tag).replace(/\D/g, ''), 10);
    const pranchas = getPranchasList();
    if (!pranchas.length) return null;
    if (Number.isFinite(num)) {
      const match = pranchas.find(p =>
        Array.isArray(p.tagRanges) && p.tagRanges.some(([min, max]) => num >= min && num <= max)
      );
      if (match) return match;
    }
    const curCad = getCadernosList().find(c => c.id === activeCadernoId);
    if (curCad?.pranchaId) {
      return pranchas.find(p => p.id === curCad.pranchaId) || pranchas[0];
    }
    return pranchas[0];
  }

  /* ================= Cache Offline de PDFs & Projetos ================= */
  let offlineCacheState = { cached: 0, total: 0, downloading: false, startedAuto: false };
  let activeOfflinePrecachePromise = null;

  function toAbsUrl(relOrAbs) {
    try { return new URL(relOrAbs, window.location.href).href; } catch (_) { return String(relOrAbs || ''); }
  }

  async function openProjectsCache() {
    if (typeof caches === 'undefined') return null;
    try { return await caches.open(PROJECTS_CACHE_NAME); } catch (_) { return null; }
  }

  async function fetchPdfArrayBufferCached(url) {
    const absUrl = toAbsUrl(url);
    const cache = await openProjectsCache();
    if (cache) {
      const hit = await cache.match(absUrl, { ignoreSearch: true }) || await caches.match(absUrl, { ignoreSearch: true });
      if (hit) {
        return await hit.arrayBuffer();
      }
    }
    if (navigator.onLine === false) {
      throw new Error('PDF não baixado para uso offline. Conecte-se à internet e clique em "Salvar Offline" para gravar as pranchas e cadernos.');
    }
    const resp = await fetch(absUrl);
    if (!resp.ok) throw new Error(`Falha HTTP ${resp.status} ao carregar PDF`);
    if (cache && resp.status === 200) {
      cache.put(absUrl, resp.clone()).catch(() => { });
      setTimeout(() => refreshOfflineCacheStatus(), 200);
    }
    return await resp.arrayBuffer();
  }

  async function getDocPdfBytes(docObj) {
    if (!docObj) throw new Error('Documento PDF inválido.');
    const revOv = revOverrides.get(String(docObj.id || ''));
    if (revOv) {
      if (!revOv.arrayBuffer && revOv.storagePath) {
        const buf = await downloadCustomPdfFromCloud(revOv);
        if (buf) {
          revOv.arrayBuffer = buf;
          await saveCustomDocToIdb(revOv);
        }
      }
      if (revOv.arrayBuffer) {
        return new Uint8Array(revOv.arrayBuffer.slice(0));
      }
    }
    if (!docObj.arrayBuffer && docObj.storagePath) {
      const buf = await downloadCustomPdfFromCloud(docObj);
      if (buf) {
        docObj.arrayBuffer = buf;
        const orig = customDocs.find(d => String(d.id) === String(docObj.id));
        if (orig && orig !== docObj) orig.arrayBuffer = buf;
        await saveCustomDocToIdb(orig || docObj);
      }
    }
    if (docObj.arrayBuffer) {
      return new Uint8Array(docObj.arrayBuffer.slice(0));
    }
    if (!docObj.file) throw new Error('Arquivo PDF não informado.');
    const buf = await fetchPdfArrayBufferCached(docObj.file);
    return new Uint8Array(buf);
  }

  async function loadPdfDocument(pdfjs, docObj) {
    const bytes = await getDocPdfBytes(docObj);
    return await pdfjs.getDocument({ data: bytes }).promise;
  }

  async function collectAllProjectAssetUrls() {
    const urls = new Set();
    urls.add(toAbsUrl(CATALOG_URL));
    urls.add(toAbsUrl('./assets/plantas/dh-04-cobertura.json'));
    urls.add(toAbsUrl('./assets/plantas/dh-07.json'));
    const cat = await ensureCatalog();
    for (const dh of (cat?.dhs || [])) {
      if (!dh?.manifestUrl) continue;
      urls.add(toAbsUrl(dh.manifestUrl));
      const mf = await ensureManifest(dh.id);
      if (!mf) continue;
      for (const list of [mf.pranchas, mf.cadernos, mf.suportes, mf.cadernosSuporte]) {
        if (!Array.isArray(list)) continue;
        for (const item of list) {
          if (item?.file) urls.add(toAbsUrl(item.file));
        }
      }
    }
    return Array.from(urls);
  }

  function updateOfflineCacheBtnUi() {
    const btn = $('pvOfflineCacheBtn');
    if (!btn) return;
    const { cached, total, downloading } = offlineCacheState;
    const online = navigator.onLine !== false;
    if (downloading) {
      btn.textContent = `⏳ Baixando offline (${cached}/${total})…`;
      btn.title = 'Baixando pranchas, cadernos e plantas 3D para uso sem internet';
      btn.disabled = true;
      return;
    }
    btn.disabled = false;
    if (total > 0 && cached >= total) {
      btn.textContent = online ? `✅ Offline (${cached}/${total})` : `📴 Offline (${cached}/${total})`;
      btn.title = 'Todas as pranchas, cadernos e plantas 3D estão salvos para abrir, pesquisar e marcar sem internet.';
    } else if (!online) {
      btn.textContent = `📴 Offline (${cached}/${total || '?'})`;
      btn.title = `${cached} de ${total} arquivos salvos neste aparelho. Conecte-se à internet para baixar o restante.`;
    } else {
      btn.textContent = total > 0 ? `⬇️ Salvar Offline (${cached}/${total})` : '⬇️ Salvar Offline';
      btn.title = 'Baixar todas as pranchas e cadernos para abrir, pesquisar e marcar sem internet.';
    }
  }

  async function refreshOfflineCacheStatus() {
    const cache = await openProjectsCache();
    const urls = await collectAllProjectAssetUrls();
    let cachedCount = 0;
    if (cache) {
      for (const u of urls) {
        const hit = await cache.match(u, { ignoreSearch: true }) || await caches.match(u, { ignoreSearch: true });
        if (hit) cachedCount++;
      }
    }
    // Inclui também todos os PDFs da nuvem / locais (customDocs) e revisões (revOverrides)
    let customTotal = 0;
    let customCached = 0;
    for (const doc of customDocs) {
      if (!doc) continue;
      customTotal++;
      if (doc.arrayBuffer) customCached++;
    }
    for (const ov of revOverrides.values()) {
      if (!ov) continue;
      customTotal++;
      if (ov.arrayBuffer) customCached++;
    }
    offlineCacheState.cached = cachedCount + customCached;
    offlineCacheState.total = urls.length + customTotal;
    updateOfflineCacheBtnUi();
    return offlineCacheState;
  }

  async function precacheAllProjectsOffline({ silent = false } = {}) {
    if (activeOfflinePrecachePromise) return activeOfflinePrecachePromise;
    if (navigator.onLine === false) {
      await refreshOfflineCacheStatus();
      if (!silent && typeof toast === 'function') {
        toast(`Sem internet. ${offlineCacheState.cached} de ${offlineCacheState.total} arquivos de projeto já estão prontos offline.`, true);
      }
      return offlineCacheState;
    }
    activeOfflinePrecachePromise = (async () => {
      const cache = await openProjectsCache();
      if (!cache) return offlineCacheState;
      const urls = await collectAllProjectAssetUrls();
      const customList = customDocs.filter(Boolean);
      const revList = Array.from(revOverrides.values()).filter(Boolean);
      const totalItems = urls.length + customList.length + revList.length;
      offlineCacheState.total = totalItems;
      offlineCacheState.downloading = true;
      let cachedCount = 0;
      const missing = [];
      for (const u of urls) {
        const hit = await cache.match(u, { ignoreSearch: true });
        if (hit) cachedCount++;
        else missing.push(u);
      }
      for (const doc of customList) {
        if (doc.arrayBuffer) cachedCount++;
      }
      for (const ov of revList) {
        if (ov.arrayBuffer) cachedCount++;
      }
      offlineCacheState.cached = cachedCount;
      updateOfflineCacheBtnUi();

      // Garante também o pdf.js e o worker no cache de shell/projetos
      if (typeof caches !== 'undefined') {
        for (const libUrl of [PDFJS_CDN, PDFJS_WORKER]) {
          try {
            const hit = await caches.match(libUrl);
            if (!hit) {
              const r = await fetch(libUrl);
              if (r && (r.status === 200 || r.type === 'opaque')) await cache.put(libUrl, r);
            }
          } catch (_) { }
        }
      }

      for (const u of missing) {
        if (navigator.onLine === false) break;
        try {
          const resp = await fetch(u);
          if (resp && resp.status === 200) {
            await cache.put(u, resp);
            cachedCount++;
            offlineCacheState.cached = cachedCount;
            updateOfflineCacheBtnUi();
          }
        } catch (err) {
          console.warn('ProjetosVistas: falha ao salvar arquivo offline:', u, err);
        }
      }
      // Baixa também PDFs customizados / revisões salvos na nuvem para o IndexedDB local
      for (const doc of customList) {
        if (navigator.onLine === false) break;
        if (doc && !doc.arrayBuffer && doc.storagePath) {
          try {
            const buf = await downloadCustomPdfFromCloud(doc);
            if (buf) {
              doc.arrayBuffer = buf;
              await saveCustomDocToIdb(doc);
              cachedCount++;
              offlineCacheState.cached = cachedCount;
              updateOfflineCacheBtnUi();
            }
          } catch (err) {
            console.warn('ProjetosVistas: falha ao baixar PDF da nuvem para offline:', doc.code, err);
          }
        }
      }
      for (const ov of revList) {
        if (navigator.onLine === false) break;
        if (ov && !ov.arrayBuffer && ov.storagePath) {
          try {
            const buf = await downloadCustomPdfFromCloud(ov);
            if (buf) {
              ov.arrayBuffer = buf;
              await saveCustomDocToIdb(ov);
              cachedCount++;
              offlineCacheState.cached = cachedCount;
              updateOfflineCacheBtnUi();
            }
          } catch (err) {
            console.warn('ProjetosVistas: falha ao baixar revisão da nuvem para offline:', ov.file, err);
          }
        }
      }
      offlineCacheState.downloading = false;
      updateOfflineCacheBtnUi();
      if (!silent && typeof toast === 'function') {
        if (cachedCount >= totalItems) {
          toast(`Projetos prontos para uso sem internet (${cachedCount}/${totalItems} arquivos salvos).`);
        } else {
          toast(`${cachedCount} de ${totalItems} arquivos salvos para uso offline.`, true);
        }
      }
      return offlineCacheState;
    })().finally(() => {
      offlineCacheState.downloading = false;
      activeOfflinePrecachePromise = null;
      updateOfflineCacheBtnUi();
    });
    return activeOfflinePrecachePromise;
  }

  /* ================= Carregamento de pdf.js e Catálogo ================= */
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Falha ao carregar biblioteca PDF: ' + src));
      document.head.appendChild(s);
    });
  }

  async function ensurePdfJs() {
    if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
      return window.pdfjsLib;
    }
    if (!pdfjsPromise) {
      pdfjsPromise = loadScript(PDFJS_CDN).then(() => {
        if (!window.pdfjsLib) throw new Error('pdf.js indisponível');
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
        return window.pdfjsLib;
      });
    }
    try {
      return await pdfjsPromise;
    } catch (e) {
      pdfjsPromise = null;
      throw e;
    }
  }

  async function ensureCatalog() {
    if (catalog) return catalog;
    try {
      const r = await fetch(CATALOG_URL, { cache: 'no-cache' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      catalog = await r.json();
      safeLocalSet(CATALOG_CACHE_KEY, JSON.stringify(catalog));
    } catch (e) {
      console.warn('ProjetosVistas: usando catálogo offline de backup', e);
      try {
        const cached = localStorage.getItem(CATALOG_CACHE_KEY);
        if (cached) catalog = JSON.parse(cached);
      } catch (_) { }
      if (!catalog) {
        catalog = {
          version: 1,
          dhs: [
            { id: 'dh-04', dhCode: 'DH 04', label: 'DH 04 — Setor 04', manifestUrl: null, planta3dId: null },
            { id: 'dh-07', dhCode: 'DH 07', label: 'DH 07 — Maquete 3D', manifestUrl: null, planta3dId: 'dh-07' }
          ]
        };
      }
    }
    return catalog;
  }

  async function ensureManifest(dhId) {
    if (manifests.has(dhId)) return manifests.get(dhId);
    const entry = catalog?.dhs?.find(d => d.id === dhId);
    if (!entry || !entry.manifestUrl) return null;
    try {
      const r = await fetch(entry.manifestUrl, { cache: 'no-cache' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const data = await r.json();
      manifests.set(dhId, data);
      safeLocalSet(MANIFEST_CACHE_PREFIX + dhId, JSON.stringify(data));
      return data;
    } catch (e) {
      console.warn('ProjetosVistas: tentando manifesto offline de', dhId, e);
      try {
        const cached = localStorage.getItem(MANIFEST_CACHE_PREFIX + dhId);
        if (cached) {
          const data = JSON.parse(cached);
          manifests.set(dhId, data);
          return data;
        }
      } catch (_) { }
      try {
        const cache = await openProjectsCache();
        const absUrl = toAbsUrl(entry.manifestUrl);
        const hit = (cache && await cache.match(absUrl, { ignoreSearch: true })) || (typeof caches !== 'undefined' && await caches.match(absUrl, { ignoreSearch: true }));
        if (hit) {
          const data = await hit.json();
          manifests.set(dhId, data);
          safeLocalSet(MANIFEST_CACHE_PREFIX + dhId, JSON.stringify(data));
          return data;
        }
      } catch (_) { }
      return null;
    }
  }

  function setBusy(text) {
    const el = $('pvBusy');
    if (!el) return;
    el.hidden = !text;
    const lbl = $('pvBusyTxt');
    if (lbl && text) lbl.textContent = text;
  }

  function setStatusMsg(text) {
    const el = $('pvMsg');
    if (el) el.textContent = text || '';
  }

  /* ================= Motor de Prancha Vetorial + Hotspots de TAG ================= */
  async function loadPrancha(pranchaId, autoFocusTag = null, opts = null) {
    const list = getActiveSheetList();
    const prancha = opts?.overrideDoc || list.find(p => p.id === pranchaId) || list[0];
    if (!prancha) {
      renderEmptyPranchaState();
      return;
    }
    activePranchaId = prancha.id;
    pranchaSelectedTag = null;
    pranchaSelectedMarkupId = null;
    pranchaActiveVistaId = 'geral';
    chillerPinEditMode = false;
    clearHiResOverlay();
    if (pranchaBaseRenderTask) {
      try { pranchaBaseRenderTask.cancel(); } catch (_) { }
      pranchaBaseRenderTask = null;
    }
    if ($('pvTagCard')) $('pvTagCard').hidden = true;
    if ($('pvMarkupPopover')) $('pvMarkupPopover').hidden = true;
    renderPranchaSidebarList();
    renderVistasBar(prancha);
    renderChillerBar();
    renderChillerGeneralPins();

    const token = ++pranchaRenderToken;
    setBusy(`Carregando prancha ${prancha.code}…`);
    setStatusMsg(`Abrindo ${prancha.code} (${prancha.pavimento})…`);

    try {
      const pdfjs = await ensurePdfJs();
      const doc = await loadPdfDocument(pdfjs, prancha);
      if (token !== pranchaRenderToken) return;

      pranchaPdfDoc = doc;
      pranchaNumPages = doc.numPages;
      pranchaPageNum = Math.max(1, Math.min(pranchaNumPages, opts?.initialPage || 1));

      // Se um PDF de suporte enviado tem mais de 1 página, ele é um Caderno de Suportes -> move automaticamente para 📋 Cadernos Suportes!
      if (!isCopyMode() && isSupportMode() && pranchaNumPages > 1 && String(prancha.id || '').startsWith('custom-')) {
        prancha.kind = 'caderno-suporte';
        prancha.pages = pranchaNumPages;
        prancha.area = 'Caderno de Suportes';
        await saveCustomDocToIdb(prancha);
        updateManagePdfsBadge();
        activeMode = 'cadernos-suporte';
        activeCadernoId = prancha.id;
        safeLocalSet('obraflow_proj_mode_v1', activeMode);
        renderShellBody(true);
        await loadCaderno(prancha.id);
        if (typeof toast === 'function') toast(`"${prancha.code}" (${pranchaNumPages} pág.) movido automaticamente para 📋 Cadernos Suportes!`);
        return;
      }


      // Se um PDF de suporte enviado tem mais de 1 página, ele é um Caderno de Suportes -> move automaticamente para 📋 Cadernos Suportes!
      if (isSupportMode() && pranchaNumPages > 1 && String(prancha.id || '').startsWith('custom-')) {
        prancha.kind = 'caderno-suporte';
        prancha.pages = pranchaNumPages;
        prancha.area = 'Caderno de Suportes';
        await saveCustomDocToIdb(prancha);
        updateManagePdfsBadge();
        activeMode = 'cadernos-suporte';
        activeCadernoId = prancha.id;
        safeLocalSet('obraflow_proj_mode_v1', activeMode);
        renderShellBody(true);
        await loadCaderno(prancha.id);
        if (typeof toast === 'function') toast(`"${prancha.code}" (${pranchaNumPages} pág.) movido automaticamente para 📋 Cadernos Suportes!`);
        return;
      }

      await renderPranchaPage(prancha, token);

      if (autoFocusTag) {
        focusTagOnPrancha(autoFocusTag);
      }
    } catch (e) {
      console.error('ProjetosVistas: erro ao abrir prancha', e);
      setStatusMsg('⚠ Erro ao abrir prancha PDF: ' + (e.message || e));
    } finally {
      if (token === pranchaRenderToken) setBusy('');
    }
  }

  async function renderPranchaPage(prancha, token) {
    if (!pranchaPdfDoc) return;
    const canvas = $('pvCanvas');
    const stage = $('pvStage');
    const viewportEl = $('pvViewport');
    if (!canvas || !stage || !viewportEl) return;

    const page = await pranchaPdfDoc.getPage(pranchaPageNum);
    if (token !== pranchaRenderToken) return;
    pranchaPdfPage = page;
    cachedCanvasPixels = null;

    // Renderiza base nítida (3200px no desktop; 2600px em tablet/touch para equilibrar nitidez inicial e memória GPU)
    const vp1 = page.getViewport({ scale: 1 });
    const isTouch = isTouchOrTabletDevice();
    const targetMaxPx = isTouch ? 2600 : 3200;
    const renderScale = targetMaxPx / Math.max(vp1.width, vp1.height);
    pranchaBaseScale = renderScale;
    const vp = page.getViewport({ scale: renderScale });

    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    pranchaBaseW = canvas.width;
    pranchaBaseH = canvas.height;
    lastAppliedInvScale = '';
    lastAppliedZoomText = '';
    stage.style.width = pranchaBaseW + 'px';
    stage.style.height = pranchaBaseH + 'px';
    const hw = $('pvHotspotsWrap');
    if (hw) {
      hw.style.width = pranchaBaseW + 'px';
      hw.style.height = pranchaBaseH + 'px';
    }

    clearHiResOverlay();
    if (pranchaBaseRenderTask) {
      try { pranchaBaseRenderTask.cancel(); } catch (_) { }
      pranchaBaseRenderTask = null;
    }

    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    const baseRenderStart = performance.now();
    try {
      pranchaBaseRenderTask = page.render({ canvasContext: ctx, viewport: vp });
      await pranchaBaseRenderTask.promise;
    } catch (renderErr) {
      if (renderErr && renderErr.name === 'RenderingCancelledException') return;
      throw renderErr;
    } finally {
      pranchaBaseRenderTask = null;
    }
    if (token !== pranchaRenderToken) return;
    const baseRenderMs = performance.now() - baseRenderStart;
    if (isTouch && baseRenderMs > 850) {
      hiResHeavyPageKeys.add(`${getActivePranchaKey()}::p${pranchaPageNum}`);
    }

    // Extrai todos os textos vetoriais e anotações AutoCAD SHX da prancha para identificar TAGs automaticamente
    const [textContent, annotations] = await Promise.all([
      page.getTextContent(),
      page.getAnnotations().catch(() => [])
    ]);
    if (token !== pranchaRenderToken) return;

    extractTagsAndHeadingsFromText(textContent, vp, prancha, annotations);
    if (isCurrentPranchaTypical() && pranchaTags.length) {
      const cfg = getChillerConfig(activeDhId);
      const uniqueBase = Array.from(new Set(pranchaTags.map(t => t.tag)));
      if (cfg && JSON.stringify(cfg.typicalTags || []) !== JSON.stringify(uniqueBase)) {
        cfg.typicalTags = uniqueBase;
        cfg.updatedAt = new Date().toISOString();
        scheduleChillerConfigSync();
      }
    }
    if (isCurrentPranchaGeneral() && pranchaDetectedChillers.length >= 2) {
      const cfg = getChillerConfig(activeDhId);
      const hasStaleValveTags = cfg && Array.isArray(cfg.units) && cfg.units.some(u => /^CH-\d+\.\d+-\d+-\d+$/i.test(u.id));
      const foundMoreReal = cfg && Array.isArray(cfg.units) && pranchaDetectedChillers.length > cfg.units.length && pranchaDetectedChillers.length <= 24;
      if (cfg && (!cfg.autoDetectedTags || hasStaleValveTags || foundMoreReal)) {
        applyDetectedChillersFromPdf(cfg, pranchaDetectedChillers, { forcePins: true, silent: false });
      }
    }
    autoEnsureAllChillerSpools(activeDhId, { silent: false });
    renderChillerBar();
    renderPranchaHotspots();
    renderChillerGeneralPins();
    renderPranchaMarkups();
    renderPranchaTagsPanel();
    ensurePranchaCadernosScanned();
    if (isCurrentPranchaTypical() && typicalChillerViewportState && typicalChillerViewportState.pranchaId === prancha.id) {
      pranchaZoom = typicalChillerViewportState.zoom;
      pranchaPanX = typicalChillerViewportState.panX;
      pranchaPanY = typicalChillerViewportState.panY;
      applyPranchaTransform();
    } else {
      fitPranchaToViewport();
    }

    if (isCurrentPranchaTypical()) {
      const u = getActiveChillerUnit();
      const st = u ? computeChillerUnitStats(u.id, activeDhId) : null;
      setStatusMsg(`❄️ ${u ? `${u.label} (${u.id})` : 'Prancha Típica'} · ${pranchaTags.length} TAGs · ${st ? `${st.installed}/${st.total} instalados (${st.pct}%) · ${st.received}/${st.total} recebidos (${st.receivedPct}%)` : ''} · Pinte TAGs e tubos individualmente para este Chiller.`);
    } else if (isCurrentPranchaGeneral()) {
      setStatusMsg(`🗺️ ${prancha.code} · Planta Geral dos Chillers · Clique em qualquer Chiller na planta para abrir e pintar seus spools (ou use 📍 Mover Pins para alinhar).`);
    } else if (pranchaTags.length === 0) {
      setStatusMsg(`⚠️ ${prancha.code}: nenhuma TAG selecionável detectada no PDF (texto vetorizado/SHX ou sem camada de texto). Use 🖍️ Marcar Tubo para pintar os trechos.`);
    } else {
      setStatusMsg(`${prancha.code} · ${pranchaTags.length} TAGs · 🔵 Azul = Instalado Hoje · 🟢 Verde = Instalado Anterior · Use 🖍️ Marcar Tubo ou ⬜ Cavalete para pintar trechos.`);
    }
  }

  function clearHiResOverlay() {
    hiResToken++;
    if (hiResTimer) { clearTimeout(hiResTimer); hiResTimer = null; }
    if (hiResRenderTask) {
      try { hiResRenderTask.cancel(); } catch (_) { }
      hiResRenderTask = null;
    }
    const hi = $('pvHiResCanvas');
    if (hi && hi.style.opacity !== '0') hi.style.opacity = '0';
  }

  function getHiResEffectiveDpr(vw, vh, isTouch) {
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Garante que o tile HD nunca estoure o limite de pixels de GPU em tablets de altíssima resolução
    if (isTouch && vw > 0 && vh > 0) {
      const maxPixels = 5200000;
      const curPixels = vw * vh * dpr * dpr;
      if (curPixels > maxPixels) {
        dpr = Math.max(1.25, Math.sqrt(maxPixels / (vw * vh)));
      }
    }
    return dpr;
  }

  function scheduleHiResViewportRender() {
    clearHiResOverlay();
    if (pranchaInteracting || !pranchaPdfPage || !isSheet2dMode()) return;
    const isTouch = isTouchOrTabletDevice();
    const vpEl = $('pvViewport');
    const vw = vpEl ? Math.max(100, vpEl.clientWidth) : 1024;
    const vh = vpEl ? Math.max(100, vpEl.clientHeight) : 768;
    const dpr = getHiResEffectiveDpr(vw, vh, isTouch);
    // Ativa overlay vetorial HD sempre que o zoom se aproximar ou superar a resolução nativa do canvas base
    if (pranchaZoom * dpr <= 0.85) return;
    const pageKey = `${getActivePranchaKey()}::p${pranchaPageNum}`;
    const isHeavy = isTouch && hiResHeavyPageKeys.has(pageKey);
    // Em PDFs CAD pesados no tablet, usa apenas um debounce um pouco maior ao parar o dedo (sem nunca desligar o HD)
    const delayMs = isTouch ? (isHeavy ? 380 : 240) : 140;
    hiResTimer = setTimeout(() => {
      hiResTimer = null;
      if (pranchaInteracting) return;
      renderHiResViewportTile();
    }, delayMs);
  }

  async function renderHiResViewportTile() {
    if (pranchaInteracting) return;
    const vpEl = $('pvViewport');
    const hi = $('pvHiResCanvas');
    if (!vpEl || !hi || !pranchaPdfPage) return;

    const myToken = ++hiResToken;
    const isTouch = isTouchOrTabletDevice();
    const vw = Math.max(100, vpEl.clientWidth);
    const vh = Math.max(100, vpEl.clientHeight);
    const dpr = getHiResEffectiveDpr(vw, vh, isTouch);

    // Captura snapshot consistente do estado de zoom/pan para este tile
    const snapZoom = pranchaZoom;
    const snapPanX = pranchaPanX;
    const snapPanY = pranchaPanY;

    // Escala vetorial real do PDF na tela atual, protegida contra estouro de canvas interno do pdf.js em zooms extremos
    const vp1 = pranchaPdfPage.getViewport({ scale: 1 });
    const desiredScale = pranchaBaseScale * snapZoom * dpr;
    const maxVpDim = isTouch ? 16000 : 28000;
    const maxSafeScale = maxVpDim / Math.max(1, vp1.width, vp1.height);
    const renderScale = Math.min(desiredScale, maxSafeScale);
    const postScale = desiredScale / Math.max(0.0001, renderScale);

    const targetW = Math.round(vw * dpr);
    const targetH = Math.round(vh * dpr);
    if (targetW < 10 || targetH < 10) return;

    const sheetX = snapPanX * dpr;
    const sheetY = snapPanY * dpr;
    const sheetW = pranchaBaseW * snapZoom * dpr;
    const sheetH = pranchaBaseH * snapZoom * dpr;

    // Usa offsetX/offsetY diretamente no viewport (API oficial do PDF.js para tiles/pan),
    // evitando passar translação em render({ transform }) ou clip prévio no ctx, que fazem
    // textos, cotas, anotações e grupos de transparência desaparecerem em PDFs CAD/Revit.
    const vp = pranchaPdfPage.getViewport({
      scale: renderScale,
      offsetX: sheetX / postScale,
      offsetY: sheetY / postScale
    });

    // Renderiza em canvas offscreen limpo e sem clip prévio (idêntico ao canvas base)
    const tmp = document.createElement('canvas');
    tmp.width = targetW;
    tmp.height = targetH;
    const ctx = tmp.getContext('2d', { alpha: false });
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);

    const t0 = performance.now();
    try {
      const renderParams = {
        canvasContext: ctx,
        viewport: vp
      };
      if (window.pdfjsLib?.AnnotationMode?.ENABLE != null) {
        renderParams.annotationMode = window.pdfjsLib.AnnotationMode.ENABLE;
      }
      if (Math.abs(postScale - 1) > 0.0001) {
        renderParams.transform = [postScale, 0, 0, postScale, 0, 0];
      }
      hiResRenderTask = pranchaPdfPage.render(renderParams);
      await hiResRenderTask.promise;
      hiResRenderTask = null;
      const elapsed = performance.now() - t0;
      if (isTouch && elapsed > 380) {
        hiResHeavyPageKeys.add(`${getActivePranchaKey()}::p${pranchaPageNum}`);
      }
      if (myToken === hiResToken && !pranchaInteracting) {
        if (hi.width !== targetW) hi.width = targetW;
        if (hi.height !== targetH) hi.height = targetH;
        hi.style.width = vw + 'px';
        hi.style.height = vh + 'px';
        const hctx = hi.getContext('2d', { alpha: false });
        if (hctx) {
          hctx.setTransform(1, 0, 0, 1, 0, 0);
          hctx.fillStyle = '#cbd5e1';
          hctx.fillRect(0, 0, targetW, targetH);
          hctx.save();
          hctx.beginPath();
          hctx.rect(sheetX, sheetY, sheetW, sheetH);
          hctx.clip();
          hctx.drawImage(tmp, 0, 0);
          hctx.restore();
          hi.style.opacity = '1';
        }
      }
    } catch (e) {
      if (e?.name !== 'RenderingCancelledException') {
        console.warn('ProjetosVistas: hi-res render aviso:', e);
      }
    } finally {
      tmp.width = 0;
      tmp.height = 0;
    }
  }

  const SUPPORT_TAG_RE = /\b(?:ST|SUP|SM|SF|SG|SA|SH|SP)-?\d{2,5}[A-Z]?\b/gi;

  function normalizeSupportCode(raw) {
    const up = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
    const m = up.match(/^([A-Z]{2,3})-?(\d{2,5}[A-Z]?)$/);
    return m ? `${m[1]}-${m[2]}` : up;
  }

  function extractTagsAndHeadingsFromText(textContent, vp, prancha, annotations = []) {
    pranchaTags = [];
    pranchaTagSectorHintMap = new Map();
    pranchaIsFanWallSheet = false;
    pranchaTextItems = [];
    pranchaDetectedChillers = [];
    const seenPositions = [];
    const seenChillerIds = new Set();
    // Casa TAGs reais de equipamento Chiller (ex: CH-4-4.1-1, CH-SC-Z-2-1, CH-SC2-1), ignorando válvulas (EV-CH-..., VBO-CH-..., sufixo -01..-09)
    const CHILLER_EQUIP_RE = /(?:^|[\s(,;])(CH-[A-Z0-9]+(?:[-.][A-Z0-9]+)+)(?=$|[\s),;])/gi;
    const supportMode = isSupportMode();
    const VALVE_TAG_RE = /\b(?:VBO|VEF|VBL|VRE|VGV|VGL|VRT|VMO|VPC|VPR|VAG|EV)-[A-Z0-9]+(?:[.-][A-Z0-9]+)+\b/gi;
    const valveTags = [];
    const seenValves = [];
    // Deduplica apenas caixas realmente coincidentes/sobrepostas (ex.: texto + anotação SHX no mesmo ponto),
    // sem eliminar TAGs vizinhas distintas com o mesmo número (ex.: dois tubos 1574 próximos um do outro).
    const isSameTagPosition = (p, x, y, w, h) => {
      const dx = Math.abs(p.xPct - x);
      const dy = Math.abs(p.yPct - y);
      if (Math.hypot(dx, dy) < 0.0022) return true;
      return dx < ((p.wPct || 0.006) + (w || 0.006)) * 0.42
        && dy < ((p.hPct || 0.004) + (h || 0.004)) * 0.42;
    };

    const ranges = (Array.isArray(prancha?.tagRanges) && !revOverrides.has(String(prancha?.id || ''))) ? prancha.tagRanges : null;
    const knownSpoolTags = new Set();
    for (const s of (typeof spoolDb !== 'undefined' && Array.isArray(spoolDb) ? spoolDb : [])) {
      const base = stripTagDecorations(stripTagInstanceSuffix(s?.number || ''));
      if (!base) continue;
      knownSpoolTags.add(base);
      if (/^0+\d{3}$/.test(base)) knownSpoolTags.add(base.replace(/^0+/, ''));
      if (/^\d{3}$/.test(base)) knownSpoolTags.add('0' + base);
    }
    const isLikelySpoolTag = (txt) => {
      if (!/^\d{3,4}$/.test(txt)) return false;
      const n = parseInt(txt, 10);
      // Ignora anos comuns de legenda (2020..2035) e códigos de carimbo
      if (n >= 2020 && n <= 2035) return false;
      if (txt === '9900' || txt === '3931') return false;
      if (ranges && ranges.length) {
        return ranges.some(([min, max]) => n >= min && n <= max);
      }
      // TAGs de 3 dígitos (ex.: Fan Wall 300..418) só entram se existirem no cadastro de spools para evitar cotas/diâmetros
      if (txt.length === 3) {
        return knownSpoolTags.has(txt) || knownSpoolTags.has('0' + txt);
      }
      if (knownSpoolTags.has(txt)) return true;
      return n >= 100 && n <= 9999;
    };

    // Constrói lista normalizada de caixas de texto e mescla fragmentos adjacentes
    // (AutoCAD/Revit frequentemente exporta TAGs como caracteres separados: "8","0","2","5" ou "80","25")
    const rawBoxes = [];
    for (const item of textContent.items || []) {
      const raw = String(item.str || '').trim();
      if (!raw) continue;
      // Converte coordenada PDF para caixa exata no viewport (suporta texto horizontal 0° e vertical ±90° "em pé"!)
      const tx = window.pdfjsLib.Util.transform(vp.transform, item.transform);
      const runLen = Math.hypot(tx[0], tx[1]) || 1;
      const ascLen = Math.hypot(tx[2], tx[3]) || runLen;
      const bx = tx[0] / runLen, by = tx[1] / runLen;
      const ax = tx[2] / ascLen, ay = tx[3] / ascLen;
      const fontH = ascLen;
      const wPx = Math.max(fontH * Math.min(1.6, Math.max(0.55, raw.length * 0.55)), (item.width || 6) * (vp.scale || 1));
      const isVertical = Math.abs(by) > Math.abs(bx);

      const descPx = fontH * 0.12;
      const capPx = fontH * 0.82;
      const bx0 = tx[4] - ax * descPx, by0 = tx[5] - ay * descPx;
      const x1 = bx0 + bx * wPx, y1 = by0 + by * wPx;
      const x2 = tx[4] + ax * capPx, y2 = tx[5] + ay * capPx;
      const x3 = x2 + bx * wPx, y3 = y2 + by * wPx;
      const minX = Math.min(bx0, x1, x2, x3), maxX = Math.max(bx0, x1, x2, x3);
      const minY = Math.min(by0, y1, y2, y3), maxY = Math.max(by0, y1, y2, y3);
      rawBoxes.push({ raw, minX, maxX, minY, maxY, fontH, isVertical });
    }

    // Inclui textos de anotações PDF (AutoCAD SHX Text exportado com PDFSHX=1)
    for (const annot of (Array.isArray(annotations) ? annotations : [])) {
      const raw = String(annot?.contentsObj?.str ?? annot?.contents ?? annot?.fieldValue ?? '').trim();
      if (!raw || !Array.isArray(annot?.rect) || annot.rect.length !== 4) continue;
      let rect;
      try {
        rect = vp.convertToViewportRectangle(annot.rect);
      } catch (_) {
        continue;
      }
      if (!Array.isArray(rect) || rect.length !== 4) continue;
      const minX = Math.min(rect[0], rect[2]);
      const maxX = Math.max(rect[0], rect[2]);
      const minY = Math.min(rect[1], rect[3]);
      const maxY = Math.max(rect[1], rect[3]);
      const bw = Math.max(2, maxX - minX);
      const bh = Math.max(2, maxY - minY);
      const isVertical = bh > bw * 1.4;
      const fontH = Math.max(4, Math.min(bw, bh));
      rawBoxes.push({ raw, minX, maxX, minY, maxY, fontH, isVertical });
    }

    // Mescla fragmentos curtos adjacentes na mesma linha (horizontal) ou coluna (vertical)
    const mergedBoxes = [];
    const fragCandidates = rawBoxes.filter(b => b.raw.length <= 4 && /^[A-Za-z0-9\-/]+$/.test(b.raw));
    const mergeGroup = (list, vertical) => {
      const sorted = list.slice().sort((a, b) => vertical
        ? (Math.round(((a.minX + a.maxX) * 0.5) / Math.max(3, a.fontH * 0.7)) - Math.round(((b.minX + b.maxX) * 0.5) / Math.max(3, b.fontH * 0.7))) || (a.minY - b.minY)
        : (Math.round(((a.minY + a.maxY) * 0.5) / Math.max(3, a.fontH * 0.7)) - Math.round(((b.minY + b.maxY) * 0.5) / Math.max(3, b.fontH * 0.7))) || (a.minX - b.minX)
      );
      let cur = null;
      const flush = () => {
        if (cur && cur.parts > 1 && cur.raw.length >= 4 && cur.raw.length <= 12) {
          mergedBoxes.push(cur);
        }
        cur = null;
      };
      for (const b of sorted) {
        if (!cur) {
          cur = { ...b, parts: 1 };
          continue;
        }
        const fh = Math.max(cur.fontH, b.fontH, 4);
        const aligned = vertical
          ? Math.abs(((cur.minX + cur.maxX) * 0.5) - ((b.minX + b.maxX) * 0.5)) <= fh * 0.75
          : Math.abs(((cur.minY + cur.maxY) * 0.5) - ((b.minY + b.maxY) * 0.5)) <= fh * 0.75;
        const gap = vertical ? (b.minY - cur.maxY) : (b.minX - cur.maxX);
        if (aligned && gap >= -fh * 0.6 && gap <= fh * 0.95 && (cur.raw.length + b.raw.length) <= 12) {
          cur.raw += b.raw;
          cur.minX = Math.min(cur.minX, b.minX);
          cur.maxX = Math.max(cur.maxX, b.maxX);
          cur.minY = Math.min(cur.minY, b.minY);
          cur.maxY = Math.max(cur.maxY, b.maxY);
          cur.fontH = fh;
          cur.parts++;
        } else {
          flush();
          cur = { ...b, parts: 1 };
        }
      }
      flush();
    };
    mergeGroup(fragCandidates.filter(b => !b.isVertical), false);
    mergeGroup(fragCandidates.filter(b => b.isVertical), true);

    const allBoxes = rawBoxes.concat(mergedBoxes);

    for (const box of allBoxes) {
      const { raw, minX, maxX, minY, maxY, isVertical } = box;
      const xPct = ((minX + maxX) * 0.5) / vp.width;
      const yPct = ((minY + maxY) * 0.5) / vp.height;
      const wPct = Math.max(0.0022, Math.min(0.08, ((maxX - minX) * 1.02) / vp.width));
      const hPct = Math.max(0.0020, Math.min(0.08, ((maxY - minY) * 1.02) / vp.height));

      if (xPct < 0 || xPct > 1 || yPct < 0 || yPct > 1) continue;

      // Ignora a região do carimbo (canto inferior direito x > 0.80 e y > 0.84)
      if (xPct > 0.80 && yPct > 0.84) continue;

      // Guarda títulos de vistas para busca inteligente de Cortes/Shafts/Fechamentos (fora do carimbo)
      if (raw.length >= 3 && (
        (!box.parts && /(CORTE|SHAFT|BY\s*PASS|FAN\s*WALL|\bFW[-_\s]|CRAH|CDU|PLANTA|FECHAMENTO|CORREDOR|SUPER\s*CORE|CAG|ANEL)/i.test(raw))
        || /(FAN\s*WALL|\bFW[-_\s]*0?\d*[AB]\b)/i.test(raw)
      )) {
        pranchaTextItems.push({ str: raw.toUpperCase(), xPct, yPct });
      }

      // Detecta TAGs reais de Chillers na planta geral (ex: CH-4-4.1-1, CH-SC-Z-2-1, etc.), ignorando válvulas (EV-CH-..., VBO-CH-..., -01/-02/-03/-04)
      if (!supportMode && /(?:^|[\s(,;])CH-[A-Z0-9]/i.test(raw)) {
        CHILLER_EQUIP_RE.lastIndex = 0;
        const foundHere = [];
        let cm;
        while ((cm = CHILLER_EQUIP_RE.exec(raw)) !== null) {
          const cand = cm[1].toUpperCase();
          // Precisa conter dígito e não pode ter sufixo de válvula/instrumento (-01, -02, -03, -04, etc.)
          if (!/\d/.test(cand)) continue;
          if (/-0\d$/.test(cand)) continue;
          foundHere.push(cand);
        }
        if (foundHere.length) {
          foundHere.forEach((cid, idx) => {
            if (seenChillerIds.has(cid)) return;
            seenChillerIds.add(cid);
            const segW = wPct / Math.max(1, foundHere.length);
            const cx = foundHere.length > 1 ? Math.min(0.99, xPct - wPct * 0.5 + segW * (idx + 0.5)) : xPct;
            pranchaDetectedChillers.push({ id: cid, xPct: cx, yPct });
          });
        }
      }

      if (supportMode) {
        // Modo Suportes: detecta códigos como ST-0011, ST-0138, ST-0025, SUP-001 (horizontal ou vertical!)
        const matches = raw.match(SUPPORT_TAG_RE);
        if (!matches || !matches.length) continue;
        matches.forEach((m, idx) => {
          const code = normalizeSupportCode(m);
          const segW = isVertical ? wPct : (wPct / Math.max(1, matches.length));
          const segH = isVertical ? (hPct / Math.max(1, matches.length)) : hPct;
          const tokXPct = (!isVertical && matches.length > 1) ? Math.min(0.99, xPct - wPct * 0.5 + segW * (idx + 0.5)) : xPct;
          const tokYPct = (isVertical && matches.length > 1) ? Math.min(0.99, yPct - hPct * 0.5 + segH * (idx + 0.5)) : yPct;
          const dup = seenPositions.some(p => p.baseTag === code && isSameTagPosition(p, tokXPct, tokYPct, segW, segH));
          if (dup) return;
          seenPositions.push({ baseTag: code, xPct: tokXPct, yPct: tokYPct, wPct: Math.max(0.004, segW), hPct: Math.max(0.004, segH) });
          pranchaTags.push({
            tag: code,
            baseTag: code,
            xPct: tokXPct,
            yPct: tokYPct,
            wPct: Math.max(0.004, segW),
            hPct: Math.max(0.004, segH),
            raw
          });
        });
        continue;
      }

      // Modo Tubos/Spools: coleta também TAGs de válvulas (VBO-..., VEF-...) para plantas executivas sem spool
      const vMatches = raw.match(VALVE_TAG_RE);
      if (vMatches && vMatches.length) {
        vMatches.forEach((vm, vIdx) => {
          const vCode = vm.toUpperCase();
          const segW = isVertical ? wPct : (wPct / Math.max(1, vMatches.length));
          const segH = isVertical ? (hPct / Math.max(1, vMatches.length)) : hPct;
          const tokXPct = (!isVertical && vMatches.length > 1) ? Math.min(0.99, xPct - wPct * 0.5 + segW * (vIdx + 0.5)) : xPct;
          const tokYPct = (isVertical && vMatches.length > 1) ? Math.min(0.99, yPct - hPct * 0.5 + segH * (vIdx + 0.5)) : yPct;
          const dup = seenValves.some(p => p.tag === vCode && isSameTagPosition(p, tokXPct, tokYPct, segW, segH));
          if (dup) return;
          seenValves.push({ tag: vCode, xPct: tokXPct, yPct: tokYPct, wPct: Math.max(0.006, segW), hPct: Math.max(0.004, segH) });
          valveTags.push({
            tag: vCode,
            baseTag: vCode,
            isValve: true,
            xPct: tokXPct,
            yPct: tokYPct,
            wPct: Math.max(0.006, segW),
            hPct: Math.max(0.004, segH),
            raw
          });
        });
      }

      // Modo Tubos/Spools: detecta TAGs de 3-4 dígitos (aceita também SP-8025, 8025-1, 8025A; ignora cotas decimais como 5,183 ou 1.900)
      const tokens = raw.split(/\s+/);
      tokens.forEach((tok, idx) => {
        if (/[.,]/.test(tok)) return;
        const m4 = tok.match(/^(?:SP[-_]?|S[-_]?)?(\d{3,4})(?:[-/][0-9A-Za-z]{1,2}|[A-Za-z])?$/i);
        const clean = m4 ? m4[1] : tok.replace(/[^0-9]/g, '');
        if (!isLikelySpoolTag(clean)) return;
        const tokW = wPct / Math.max(1, tokens.length);
        const tokXPct = tokens.length > 1 ? Math.min(0.99, xPct - wPct * 0.5 + tokW * (idx + 0.5)) : xPct;
        // Deduplica apenas etiquetas realmente sobrepostas no mesmo ponto (não descarta tubos vizinhos com mesmo número!)
        const boxW = Math.max(0.0028, tokW);
        const dup = seenPositions.some(p => p.tag === clean && isSameTagPosition(p, tokXPct, yPct, boxW, hPct));
        if (dup) return;
        seenPositions.push({ tag: clean, xPct: tokXPct, yPct, wPct: boxW, hPct });
        pranchaTags.push({
          tag: clean,
          baseTag: clean,
          xPct: tokXPct,
          yPct,
          wPct: boxW,
          hPct,
          raw
        });
      });
    }

    // Em plantas executivas (DE-TUB) ou pranchas sem números de spool, usa as válvulas (VBO/VEF/EV...);
    // em pranchas mistas (ou cópias livres) que contêm spools E válvulas, mescla ambas para permitir marcar válvulas também!
    if (!supportMode && valveTags.length) {
      if (pranchaTags.length === 0 || /DE-TUB/i.test(String(prancha?.code || prancha?.title || ''))) {
        pranchaTags = valveTags;
      } else {
        for (const vt of valveTags) {
          const overlapsExisting = pranchaTags.some(p => isSameTagPosition(p, vt.xPct, vt.yPct, vt.wPct, vt.hPct));
          if (!overlapsExisting) pranchaTags.push(vt);
        }
      }
    }

    // Quando o mesmo número de TAG/tubo/suporte repete na prancha (ex.: vários tubos 1574 ou suportes ST-0012),
    // numera cada ocorrência individualmente (#1, #2, #3...) para permitir marcar CADA um separadamente!
    if (pranchaTags.length) {
      const counts = new Map();
      pranchaTags.forEach(t => counts.set(t.baseTag, (counts.get(t.baseTag) || 0) + 1));
      // Ordena da esquerda para direita / cima para baixo para numeração estável
      pranchaTags.sort((a, b) => (Math.round(a.yPct * 40) - Math.round(b.yPct * 40)) || (a.xPct - b.xPct));
      const running = new Map();
      pranchaTags.forEach(t => {
        if ((counts.get(t.baseTag) || 0) > 1) {
          const seq = (running.get(t.baseTag) || 0) + 1;
          running.set(t.baseTag, seq);
          t.tag = `${t.baseTag} #${seq}`;
        }
      });

      // Detecta corredores FW A vs FW B na mesma prancha (ex.: Planta DH 04 ou Cortes 03A/03B)
      // para vincular TAGs repetidas ao setor correto (Corredor FW A vs Corredor FW B)
      const fwHeadings = [];
      for (const it of pranchaTextItems) {
        const s = String(it.str || '');
        if (/FAN\s*WALL\s*0?\d*A\b|\bFW[\s_-]*0?\d*A\b|\bFW-[\d.]+-A\b/i.test(s)) {
          fwHeadings.push({ sector: 'fw-a', xPct: it.xPct, yPct: it.yPct });
        } else if (/FAN\s*WALL\s*0?\d*B\b|\bFW[\s_-]*0?\d*B\b|\bFW-[\d.]+-B\b/i.test(s)) {
          fwHeadings.push({ sector: 'fw-b', xPct: it.xPct, yPct: it.yPct });
        }
      }
      const hasFwA = fwHeadings.some(h => h.sector === 'fw-a');
      const hasFwB = fwHeadings.some(h => h.sector === 'fw-b');
      pranchaIsFanWallSheet = hasFwA || hasFwB
        || /fan\s*wall|\bfw[\s_-]*[ab]|\bfw\s*0?\d|0202-1\.0|0212-1\.0/i.test(`${prancha?.code || ''} ${prancha?.title || ''} ${prancha?.area || ''}`)
        || pranchaTextItems.some(it => /FAN\s*WALL/i.test(it.str || ''));
      if (!pranchaIsFanWallSheet && !supportMode && pranchaTags.length) {
        // Fallback robusto: se o PDF vetorizou o título "FAN WALL", identifica a prancha pelas próprias TAGs no banco de spools
        const list = getSpoolsList();
        const idx = getSpoolLookupIndex(list);
        const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(getActiveDhCode()) : getActiveDhCode();
        let fwTagHits = 0;
        let matchedTags = 0;
        const checkedBase = new Set();
        for (const t of pranchaTags) {
          const bn = normalizeTag(t.baseTag || stripTagInstanceSuffix(t.tag));
          if (!bn || checkedBase.has(bn)) continue;
          checkedBase.add(bn);
          const cands = lookupByIndexKey(idx.byNonChillerBase, bn);
          if (!cands.length) continue;
          const dhCands = cands.filter(s => (typeof normalizeDh === 'function' ? normalizeDh(s.dh) : s.dh) === dhNorm);
          const pool = dhCands.length ? dhCands : cands;
          matchedTags++;
          if (pool.some(s => s.area === 'fw-a' || s.area === 'fw-b')) fwTagHits++;
        }
        if (matchedTags >= 5 && (fwTagHits / matchedTags) >= 0.5) {
          pranchaIsFanWallSheet = true;
        }
      }
      if (hasFwA && hasFwB) {
        for (const t of pranchaTags) {
          let bestSector = '';
          let bestDist = Infinity;
          for (const h of fwHeadings) {
            // Prioriza proximidade vertical (cortes e corredores são faixas horizontais)
            const dist = Math.abs(h.yPct - t.yPct) * 4 + Math.abs(h.xPct - t.xPct) * 0.25;
            if (dist < bestDist) {
              bestDist = dist;
              bestSector = h.sector;
            }
          }
          if (bestSector) {
            t.sectorHint = bestSector;
            pranchaTagSectorHintMap.set(normalizeTag(t.tag), bestSector);
          }
        }
      }

      // Evita sobreposição visual entre TAGs vizinhas (empilhadas ou lado a lado), mantendo folga limpa
      const GAP_Y = 0.00055;
      const GAP_X = 0.00055;
      for (let i = 0; i < pranchaTags.length; i++) {
        const a = pranchaTags[i];
        for (let j = i + 1; j < pranchaTags.length; j++) {
          const b = pranchaTags[j];
          const dx = Math.abs(a.xPct - b.xPct);
          const dy = Math.abs(a.yPct - b.yPct);
          const halfW = (a.wPct + b.wPct) * 0.5;
          const halfH = (a.hPct + b.hPct) * 0.5;
          if (dx >= halfW + GAP_X || dy >= halfH + GAP_Y) continue;
          // Decide eixo principal de separação (empilhadas verticalmente vs lado a lado)
          const overlapX = halfW + GAP_X - dx;
          const overlapY = halfH + GAP_Y - dy;
          if (dy >= 0.0008 && (overlapY <= overlapX || dy >= dx * 0.45)) {
            const maxSumH = Math.max(0.0024, (dy - GAP_Y) * 2);
            const curSumH = a.hPct + b.hPct;
            if (curSumH > maxSumH) {
              const ratio = maxSumH / curSumH;
              a.hPct = Math.max(0.0012, a.hPct * ratio);
              b.hPct = Math.max(0.0012, b.hPct * ratio);
            }
          } else if (dx >= 0.0008) {
            const maxSumW = Math.max(0.0032, (dx - GAP_X) * 2);
            const curSumW = a.wPct + b.wPct;
            if (curSumW > maxSumW) {
              const ratio = maxSumW / curSumW;
              a.wPct = Math.max(0.0016, a.wPct * ratio);
              b.wPct = Math.max(0.0016, b.wPct * ratio);
            }
          }
        }
      }
    }

    // Restaura TAGs marcadas manualmente nesta prancha (útil para PDFs com texto 100% vetorizado/SHX sem anotações)
    Object.values(getActiveMarkupsStore() || {}).forEach(m => {
      if (!isMarkupOnActivePrancha(m) || m.kind !== 'tag-pin' || !m.tag) return;
      pranchaTags.push({
        tag: m.tag,
        baseTag: stripTagInstanceSuffix(m.tag),
        xPct: m.xPct,
        yPct: m.yPct,
        wPct: m.wPct || 0.022,
        hPct: m.hPct || 0.014,
        raw: m.tag,
        isManualPin: true
      });
    });
  }

  function buildPranchaTagStockMap() {
    const stockMap = new Map();
    if (isCopyMode() || isAnySupportMode() || typeof spoolDb === 'undefined' || !Array.isArray(spoolDb)) return stockMap;

    try {
      const dhCode = typeof getActiveDhCode === 'function' ? getActiveDhCode() : '';
      const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhCode) : String(dhCode || '').trim();
      const canonBaseKey = (raw) => {
        const n = normalizeTag(raw);
        if (!n) return '';
        return /^0+\d{1,4}$/.test(n) ? n.replace(/^0+/, '') : n;
      };
      const pranchaCounts = new Map();
      pranchaTags.forEach(t => {
        if (!t || isValveTagCode(t.tag)) return;
        const baseNorm = canonBaseKey(t.baseTag || stripTagInstanceSuffix(t.tag));
        if (!baseNorm) return;
        pranchaCounts.set(baseNorm, (pranchaCounts.get(baseNorm) || 0) + 1);
      });

      const dbPools = new Map();
      spoolDb.forEach(s => {
        if (!s || !s.number) return;
        const sDh = typeof normalizeDh === 'function' ? normalizeDh(s.dh) : String(s.dh || '').trim();
        if (dhNorm && sDh && sDh !== dhNorm) return;
        const baseCode = typeof spoolBaseTagCode === 'function'
          ? spoolBaseTagCode(s.number)
          : stripTagInstanceSuffix(s.number);
        const baseNorm = canonBaseKey(baseCode);
        if (!baseNorm) return;
        if (!dbPools.has(baseNorm)) dbPools.set(baseNorm, []);
        dbPools.get(baseNorm).push(s);
      });

      const isFwSheet = pranchaIsFanWallSheet;
      const allKeys = new Set([...pranchaCounts.keys(), ...dbPools.keys()]);
      allKeys.forEach(baseNorm => {
        let pool = dbPools.get(baseNorm) || [];
        if (isFwSheet && pool.length > 1) {
          const fwPool = pool.filter(s => s.area === 'fw-a' || s.area === 'fw-b');
          if (fwPool.length) pool = fwPool;
        }
        const pranchaCount = pranchaCounts.get(baseNorm) || 0;
        const total = Math.max(pranchaCount, pool.length);
        const installed = pool.filter(s => s.status === 'installed').length;
        const inYard = pool.filter(s => s.status === 'received').length;
        const receivedTotal = installed + inYard;
        const missing = Math.max(0, total - receivedTotal);
        const locations = [...new Set(pool.map(s => s.receivedLocation).filter(Boolean))];
        stockMap.set(baseNorm, {
          total,
          pranchaCount,
          dbCount: pool.length,
          installed,
          inYard,
          receivedTotal,
          missing,
          locations,
          isRepeated: total > 1
        });
      });
    } catch (err) {
      console.warn('buildPranchaTagStockMap falhou:', err);
    }

    return stockMap;
  }

  function renderPranchaHotspots() {
    const layer = $('pvHotspots');
    if (!layer) return;
    if (!pranchaShowHotspots) {
      layer.innerHTML = '';
      return;
    }

    const curPrancha = getPranchasList().find(p => p.id === activePranchaId);
    const areaName = curPrancha ? `${curPrancha.pavimento} · ${curPrancha.area}` : '';
    const stockMap = buildPranchaTagStockMap();
    const supportMode = isAnySupportMode();

    const hasFilter = pranchaStatusFilter !== 'all' || pranchaKindFilter !== 'all';
    layer.className = 'pv-hotspots mode-' + pranchaTagStyle + (hasFilter ? ' has-filter' : '');
    layer.innerHTML = pranchaTags.map((t, idx) => {
      const sp = findSpoolByTag(t.tag);
      let stKey = getVisualStatusKey(sp);
      const rawBaseNorm = normalizeTag(t.baseTag || stripTagInstanceSuffix(t.tag));
      const baseNorm = /^0+\d{1,4}$/.test(rawBaseNorm) ? rawBaseNorm.replace(/^0+/, '') : rawBaseNorm;
      const stock = (!supportMode && !isValveTagCode(t.tag)) ? stockMap.get(baseNorm) : null;
      let ratioBadge = '';
      let stockTitleSuffix = '';

      if (stock && stock.isRepeated) {
        const isTerminal = stKey === 'installed' || stKey === 'installed-today' || stKey === 'rejected' || stKey === 'returned';
        if (!isTerminal) {
          if (stock.inYard > 0) {
            stKey = stock.missing === 0 ? 'received' : 'received-partial';
            ratioBadge = `<span class="pv-hotspot-ratio ${stock.missing === 0 ? 'is-full' : 'is-partial'}">${stock.receivedTotal}/${stock.total}</span>`;
          } else {
            stKey = 'not-started';
          }
        }
        if (stock.receivedTotal > 0) {
          const locTxt = stock.locations.length ? ` · 📍 ${stock.locations.join(', ')}` : '';
          stockTitleSuffix = ` · Estoque na obra: ${stock.receivedTotal}/${stock.total} (${stock.inYard} no pátio, ${stock.installed} inst.)${locTxt}`;
        }
      }

      const visible = !hasFilter || (matchesStatusFilter(stKey) && tagMatchesKindFilter(t.tag));
      if (!visible) {
        // Oculta apenas o texto da TAG fora do filtro usando caixa justa (sem invadir tubos/linhas do desenho)
        const maskW = Math.min(0.08, (t.wPct || 0.012) * 0.96);
        const maskH = Math.min(0.08, (t.hPct || 0.009) * 0.96);
        const maskStyle = `left:${(t.xPct * 100).toFixed(3)}%;top:${(t.yPct * 100).toFixed(3)}%;width:${(maskW * 100).toFixed(3)}%;height:${(maskH * 100).toFixed(3)}%;`;
        return `<span class="pv-hotspot-mask" aria-hidden="true" style="${maskStyle}"></span>`;
      }
      const st = STATUS_META[stKey] || STATUS_META['not-started'];
      const isSelected = pranchaSelectedTag === t.tag;
      const manualObs = isManualTagObservation(t.tag, sp) ? getTagObservationText(t.tag, sp) : '';
      const obsTitleSuffix = manualObs ? ` · 💬 Obs: ${manualObs}` : '';
      const obsDotHtml = manualObs ? `<span class="pv-hotspot-note-dot" aria-hidden="true">💬</span>` : '';
      const boxStyle = pranchaTagStyle === 'clean'
        ? `left:${(t.xPct * 100).toFixed(3)}%;top:${(t.yPct * 100).toFixed(3)}%;width:${((t.wPct || 0.012) * 100).toFixed(3)}%;height:${((t.hPct || 0.009) * 100).toFixed(3)}%;--pv-c:${st.css};--pv-bg:${st.bg};--pv-bd:${st.border};`
        : `left:${(t.xPct * 100).toFixed(3)}%;top:${(t.yPct * 100).toFixed(3)}%;--pv-c:${st.css};--pv-bg:${st.bg};--pv-bd:${st.border};`;
      const innerTxt = pranchaTagStyle === 'clean'
        ? obsDotHtml
        : `${escHtml(t.tag)}${ratioBadge ? ` ${ratioBadge}` : ''}${obsDotHtml}`;
      return `<button type="button" class="pv-hotspot ${pranchaTagStyle === 'clean' ? 'is-clean' : 'is-pill'} ${hasFilter ? 'is-filter-match' : ''} ${isSelected ? 'is-selected' : ''} ${manualObs ? 'has-notes' : ''} st-${stKey}" data-pv-tag="${escHtml(t.tag)}" data-pv-idx="${idx}" style="${boxStyle}" title="TAG ${escHtml(t.tag)} · ${st.label}${escHtml(stockTitleSuffix)}${escHtml(obsTitleSuffix)}">${innerTxt}</button>`;
    }).join('');

    layer.querySelectorAll('.pv-hotspot').forEach(btn => {
      btn.onclick = e => {
        e.stopPropagation();
        const tag = btn.dataset.pvTag;
        onPranchaTagClick(tag, areaName);
      };
    });
  }

  function onPranchaTagClick(tag, areaName = '') {
    pranchaSelectedTag = tag;
    if (pranchaMarkMode) {
      applyStatusToTag(tag, pranchaMarkStatus, areaName);
      const stKey = pranchaMarkStatus === 'installed-prev' ? 'installed' : pranchaMarkStatus;
      const st = STATUS_META[stKey] || STATUS_META['not-started'];
      setStatusMsg(`TAG ${tag} marcada como ${st.icon} ${pranchaMarkStatus === 'installed-prev' ? 'Instalado (Anterior)' : st.label}.`);
      showTagInspectorCard(tag, areaName);
      return;
    }
    renderPranchaHotspots();
    renderPranchaTagsPanel();
    showTagInspectorCard(tag, areaName);
  }

  function parseMmNumber(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    let cleaned = s;
    if (/^\d{1,3}(?:,\d{3})+$/.test(cleaned)) {
      cleaned = cleaned.replace(/,/g, '');
    } else if (/^\d{1,3}(?:\.\d{3})+$/.test(cleaned)) {
      cleaned = cleaned.replace(/\./g, '');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
    const n = parseFloat(cleaned);
    return (Number.isFinite(n) && n > 0 && n < 50000) ? Math.round(n) : null;
  }

  function formatMmBr(mm) {
    const n = Number(mm);
    if (!Number.isFinite(n) || n <= 0) return '';
    return Math.round(n).toLocaleString('pt-BR');
  }

  function normalizeDiamToken(raw) {
    return String(raw || '')
      .replace(/\s+/g, ' ')
      .replace(/(?:''|”|″|POL\.?)/gi, '"')
      .trim()
      .replace(/([^"])$/, '$1"');
  }

  function parseSpoolTableRowsFromPage(visualRows, fullText) {
    const hits = [];
    const pageHasRanhur = /TABELA\s+DE\s+TUBOS\s+RANHURAD|TUBOS\s+RANHURADOS/i.test(fullText);
    const hasTableHeader = (visualRows || []).some(r =>
      /\bTAG\b/i.test(r) && /(?:DI[ÂA]METRO|DESCRI[CÇ][AÃ]O|AMBIENTE|SETOR|QTD|COMPR)/i.test(r)
    );
    const strictRowRe = /^(.*?)\b(\d{3,5})\s+(\d+(?:\s+\d+\/\d+|\/\d+|\.\d+)?)\s*(?:"|''|”|″|POL\.?)\s+([\d.,]+)\s+(\d{1,4})\s+(TUBO.+)$/i;
    const flexRowRe = /^(.*?)\b(\d{4})\b\s+(\d+(?:\s+\d+\/\d+|\s*\/\s*\d+|\.\d+)?\s*(?:"|''|”|″|POL\.?)|DN\s*\d{2,3})\s*(.*)$/i;

    for (const row of (visualRows || [])) {
      if (/\bTAG\b.*\bDI[ÂA]METRO\b/i.test(row)) continue;
      const m = row.match(strictRowRe);
      if (m) {
        const tag = normalizeTag(m[2]);
        const nTag = parseInt(tag, 10);
        if (!pageHasRanhur && nTag >= 2020 && nTag <= 2035) continue;
        const diameter = normalizeDiamToken(m[3]);
        const lengthMm = parseMmNumber(m[4]);
        const qty = parseInt(m[5], 10) || 1;
        const material = m[6].replace(/\s+/g, ' ').trim();
        const lengthMeters = lengthMm ? +(lengthMm / 1000).toFixed(2) : null;
        const prefix = m[1].replace(/\s+/g, ' ').trim();
        const ambiente = prefix
          .replace(/^(?:SETOR\s*\d+|GERAL|DH\s*\d+)\s*/i, '')
          .replace(/\s*-\s*SETOR\s*\d+\s*$/i, '')
          .trim();
        const extremidades = pageHasRanhur
          ? 'Ranhurado'
          : (/PONTA\s*RETA/i.test(material) ? 'Ponta Reta' : (/BISEL/i.test(material) ? 'Bisel' : (/ROSC/i.test(material) ? 'Rosqueado' : '')));

        hits.push({
          tag,
          diameter,
          lengthMm,
          lengthMeters,
          qty,
          extremidades,
          material,
          tubes: [{ diameter, lengthMm, extremidades, material }],
          connections: [],
          ambiente,
          source: 'table',
          priority: 50
        });
        continue;
      }

      // Fallback flexível de linha de tabela (aceita DN, sem QTD ou sem prefixo TUBO)
      const fm = row.match(flexRowRe);
      if (!fm) continue;
      const tag = normalizeTag(fm[2]);
      const nTag = parseInt(tag, 10);
      if ((nTag >= 2020 && nTag <= 2035) || tag === '9900' || tag === '3931') continue;
      if (!hasTableHeader && !pageHasRanhur && !/(?:TUBO|ASTM|SCH|PONTA|CURVA|REDU|CHILLER|CORREDOR|GERADOR|FAN\s*WALL|SUPER\s*CORE|RAG|AAG)/i.test(row)) {
        continue;
      }
      const rawDiam = fm[3].trim();
      const diameter = /^DN\s*\d+/i.test(rawDiam) ? rawDiam.toUpperCase().replace(/\s+/g, ' ') : normalizeDiamToken(rawDiam);
      const tail = (fm[4] || '').trim();
      let lengthMm = null;
      let qty = 1;
      let material = tail;
      const lqM = tail.match(/^(\d{1,3}(?:[.,]\d{3})|\d{2,5})\s+(\d{1,3})\b\s*(.*)$/);
      if (lqM) {
        lengthMm = parseMmNumber(lqM[1]);
        qty = parseInt(lqM[2], 10) || 1;
        material = (lqM[3] || '').trim();
      } else {
        const lOnly = tail.match(/^(\d{1,3}(?:[.,]\d{3})|\d{2,5})\b\s*(.*)$/);
        if (lOnly) {
          lengthMm = parseMmNumber(lOnly[1]);
          material = (lOnly[2] || '').trim();
        }
      }
      const prefix = fm[1].replace(/\s+/g, ' ').trim();
      const ambiente = prefix
        .replace(/^(?:SETOR\s*\d+|GERAL|DH\s*\d+)\s*/i, '')
        .replace(/\s*-\s*SETOR\s*\d+\s*$/i, '')
        .trim();
      const extremidades = pageHasRanhur
        ? 'Ranhurado'
        : (/PONTA\s*RETA/i.test(material) ? 'Ponta Reta' : (/BISEL/i.test(material) ? 'Bisel' : (/ROSC/i.test(material) ? 'Rosqueado' : '')));

      hits.push({
        tag,
        diameter,
        lengthMm,
        lengthMeters: lengthMm ? +(lengthMm / 1000).toFixed(2) : null,
        qty,
        extremidades,
        material,
        tubes: [{ diameter, lengthMm, extremidades, material }],
        connections: [],
        ambiente,
        source: 'table',
        priority: 45
      });
    }
    return hits;
  }

  function parseIndividualSpoolFromPage(visualRows, fullText) {
    const rows = Array.isArray(visualRows) ? visualRows : [];
    const clean = String(fullText || '').replace(/\s+/g, ' ').trim();
    if (!clean) return null;

    // 1) Identifica a TAG do spool nesta ficha individual
    let tag = '';
    const mHeader = clean.match(/\b(\d{3,5})\s*[_-]\s*(?:TUBOS|CONEX[ÕO]ES)\s+DOS\s+SPOOLS/i);
    if (mHeader) {
      tag = normalizeTag(mHeader[1]);
    }
    if (!tag) {
      const mSpoolNo = clean.match(/(?:SPOOL\s*(?:N[oº°]?\.?|#)?|TAG)\s*[:\-]?\s*(\d{3,5})\b/i);
      if (mSpoolNo) tag = normalizeTag(mSpoolNo[1]);
    }
    if (!tag) {
      for (let i = 0; i < rows.length; i++) {
        if (/SPOOL\s*No\.?\s*:?/i.test(rows[i])) {
          const sameLine = rows[i].match(/SPOOL\s*No\.?\s*:?\s*(\d{3,5})\b/i);
          if (sameLine) { tag = normalizeTag(sameLine[1]); break; }
          for (let j = i + 1; j <= Math.min(rows.length - 1, i + 3); j++) {
            const nextM = rows[j].match(/\b(\d{3,5})\b/);
            if (nextM) {
              const n = parseInt(nextM[1], 10);
              if (!(n >= 2020 && n <= 2035) && nextM[1] !== '9900' && nextM[1] !== '3931' && nextM[1] !== '02731') {
                tag = normalizeTag(nextM[1]);
                break;
              }
            }
          }
          if (tag) break;
        }
      }
    }
    if (!tag) return null;

    // 2) Localiza blocos visuais de TUBOS e CONEXÕES
    const tubHeaderIdx = rows.findIndex(r => /TUBOS\s+DOS\s+SPOOLS/i.test(r));
    const conHeaderIdx = rows.findIndex(r => /CONEX[ÕO]ES\s+DOS\s+SPOOLS/i.test(r));
    const isFooterRow = (r) => /^(?:HEATING|COOLING|Obra:|Rua:|Cep:|Tel\.|Email:|ISO\s*A4|SPOOL\s*No)/i.test(r.trim());
    const isColHeaderRow = (r) => /Item\s*No\.?/i.test(r) && /Descri[çc][ãa]o/i.test(r);

    const tubes = [];
    if (tubHeaderIdx >= 0) {
      const tubEnd = conHeaderIdx > tubHeaderIdx ? conHeaderIdx : rows.length;
      const tubRowRe = /^(?:0?\d{1,2}\s+)?(.+?)\s+(\d+(?:\s+\d+\/\d+|\/\d+|\.\d+)?)\s*(?:"|''|”|″|POL\.?)\s+([\d.,]+)(?:\s+\(?([A-ZÀ-Úa-zà-ú0-9\/\-\s]+?)\)?)?$/i;
      for (let i = tubHeaderIdx + 1; i < tubEnd; i++) {
        const r = rows[i].trim();
        if (!r || isColHeaderRow(r)) continue;
        if (isFooterRow(r)) break;
        const tm = r.match(tubRowRe);
        if (tm) {
          const mat = tm[1].replace(/\s+/g, ' ').trim();
          const diam = normalizeDiamToken(tm[2]);
          const lenMm = parseMmNumber(tm[3]);
          const ext = (tm[4] || '').replace(/[()]/g, '').replace(/\s+/g, ' ').trim();
          tubes.push({ diameter: diam, lengthMm: lenMm, extremidades: ext, material: mat });
        }
      }
    }

    const connections = [];
    if (conHeaderIdx >= 0) {
      const conEnd = tubHeaderIdx > conHeaderIdx ? tubHeaderIdx : rows.length;
      for (let i = conHeaderIdx + 1; i < conEnd; i++) {
        const r = rows[i].trim();
        if (!r || isColHeaderRow(r)) continue;
        if (isFooterRow(r)) break;
        if (!/^\d{1,2}\s+/.test(r)) continue;
        let body = r.replace(/^\d{1,2}\s+/, '').trim();
        let qtyStr = '';
        const qM = body.match(/\s+(\d{1,3})$/);
        if (qM) {
          qtyStr = qM[1];
          body = body.slice(0, qM.index).trim();
        }
        const diams = [];
        body = body.replace(/(\d+(?:\s+\d+\/\d+|\/\d+|\.\d+)?)\s*(?:"|''|”|″)/g, (_, d) => {
          diams.push(normalizeDiamToken(d));
          return '';
        }).replace(/\s+/g, ' ').trim();
        const descClean = body.replace(/^HC_/i, '').replace(/\s+/g, ' ').trim();
        const diamLabel = diams.length ? ` (${diams.join(' × ')})` : '';
        const qtyPrefix = qtyStr ? `${qtyStr}× ` : '';
        const formatted = `${qtyPrefix}${descClean}${diamLabel}`.trim();
        if (formatted && !connections.includes(formatted) && connections.length < 8) {
          connections.push(formatted);
        }
      }
    }

    // Fallback se a tabela de tubos não casou por linha visual
    if (!tubes.length) {
      const tubIdx = clean.search(/TUBOS\s+DOS\s+SPOOLS/i);
      const conIdx = clean.search(/CONEX[ÕO]ES\s+DOS\s+SPOOLS/i);
      const tubBlock = tubIdx >= 0
        ? clean.slice(tubIdx, conIdx > tubIdx ? conIdx : Math.min(clean.length, tubIdx + 550))
        : clean;
      const fallbackM = tubBlock.match(/(TUBO[^"]*?)\s+(\d+(?:\s+\d+\/\d+|\/\d+|\.\d+)?)\s*(?:"|''|”|″|POL\.?)\s+([\d.,]+)(?:\s+\(?([A-ZÀ-Úa-zà-ú0-9\/\-]+)\)?)?/i);
      if (fallbackM) {
        tubes.push({
          material: fallbackM[1].trim(),
          diameter: normalizeDiamToken(fallbackM[2]),
          lengthMm: parseMmNumber(fallbackM[3]),
          extremidades: (fallbackM[4] || '').replace(/[()]/g, '').trim()
        });
      } else {
        const dM = tubBlock.match(/(\d+(?:\s+\d+\/\d+|\/\d+|\.\d+)?)\s*(?:"|''|”|″|POL\.?)\s+([\d.,]{2,6})\b/i);
        if (dM) {
          tubes.push({
            material: '',
            diameter: normalizeDiamToken(dM[1]),
            lengthMm: parseMmNumber(dM[2]),
            extremidades: ''
          });
        }
      }
    }

    if (!tubes.length && !connections.length) return null;

    // Resumo principal: maior diâmetro + soma dos comprimentos
    const sortedTubes = [...tubes].sort((a, b) => {
      const da = parseDiameterInches(a.diameter) || 0;
      const db = parseDiameterInches(b.diameter) || 0;
      if (db !== da) return db - da;
      return (b.lengthMm || 0) - (a.lengthMm || 0);
    });
    const mainTube = sortedTubes[0] || {};
    const uniqDiams = Array.from(new Set(sortedTubes.map(t => t.diameter).filter(Boolean)));
    const diameter = uniqDiams.length > 1 ? uniqDiams.join(' / ') : (mainTube.diameter || '');
    const totalLengthMm = tubes.reduce((sum, t) => sum + (t.lengthMm || 0), 0) || null;
    const lengthMeters = totalLengthMm ? +(totalLengthMm / 1000).toFixed(2) : null;
    const uniqExts = Array.from(new Set(tubes.map(t => t.extremidades).filter(Boolean)));
    const extremidades = uniqExts.join(' · ');
    const material = mainTube.material || '';
    const typM = clean.match(/T[ÍI]PICOS\s*=\s*(\d+)/i);
    const qty = typM ? parseInt(typM[1], 10) : null;

    return {
      tag,
      diameter,
      lengthMm: totalLengthMm,
      lengthMeters,
      qty,
      extremidades,
      material,
      tubes,
      connections,
      ambiente: '',
      source: 'individual',
      priority: 100
    };
  }

  function parseSpoolSpecsFromPageText(text, cleanTag, visualRows = null) {
    const rows = Array.isArray(visualRows) && visualRows.length
      ? visualRows
      : String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const indiv = parseIndividualSpoolFromPage(rows, text);
    if (indiv && indiv.tag === cleanTag) return indiv;
    const tableHits = parseSpoolTableRowsFromPage(rows, text);
    const hit = tableHits.find(h => h.tag === cleanTag);
    if (hit) return hit;
    return null;
  }

  function mergeSpoolInfo(existing, incoming) {
    if (!existing) return incoming;
    if (!incoming) return existing;
    const win = (incoming.priority || 0) >= (existing.priority || 0) ? incoming : existing;
    const lose = win === incoming ? existing : incoming;
    return {
      ...lose,
      ...win,
      diameter: win.diameter || lose.diameter || '',
      lengthMm: win.lengthMm || lose.lengthMm || null,
      lengthMeters: win.lengthMeters || lose.lengthMeters || null,
      qty: win.qty || lose.qty || null,
      extremidades: win.extremidades || lose.extremidades || '',
      material: win.material || lose.material || '',
      ambiente: win.ambiente || lose.ambiente || '',
      tubes: (Array.isArray(win.tubes) && win.tubes.length) ? win.tubes : (lose.tubes || []),
      connections: (Array.isArray(win.connections) && win.connections.length) ? win.connections : (lose.connections || [])
    };
  }

  async function indexSpoolCaderno(cad, existingDoc = null) {
    if (!cad) return;
    const revOv = revOverrides.get(String(cad.id || ''));
    const fKey = `${cad.id}::${revOv?.updatedAt || cad.file || cad.code || ''}`;
    if (spoolCadernoIndexedKeys.has(fKey)) return;

    let pdfjs = null;
    try { pdfjs = await ensurePdfJs(); } catch (_) { return; }

    let pdfDoc = existingDoc;
    let shouldDestroy = false;
    if (!pdfDoc) {
      if (!revOv?.arrayBuffer && !revOv?.storagePath && !cad.arrayBuffer && !cad.storagePath && !cad.file) return;
      pdfDoc = await loadPdfDocument(pdfjs, cad);
      shouldDestroy = true;
    }

    const idxKey = cad.id + '::' + cad.file;
    let tagPageIndex = cadernoTagIndexCache.get(idxKey);
    if (!tagPageIndex) {
      tagPageIndex = new Map();
      cadernoTagIndexCache.set(idxKey, tagPageIndex);
    }

    try {
      for (let p = 1; p <= pdfDoc.numPages; p++) {
        const page = await pdfDoc.getPage(p);
        const tc = await page.getTextContent();
        const items = tc.items || [];
        const fullText = items.map(i => i.str).join(' ');
        const visualRows = buildVisualRowsFromItems(items);

        // 1) Ficha individual do Spool
        const indiv = parseIndividualSpoolFromPage(visualRows, fullText);
        if (indiv && indiv.tag) {
          const info = {
            ...indiv,
            cadernoId: cad.id,
            cadernoCode: cad.code,
            dhId: cad.dhId || activeDhId,
            page: p,
            numPages: pdfDoc.numPages
          };
          spoolInfoCache.set(indiv.tag, mergeSpoolInfo(spoolInfoCache.get(indiv.tag), info));
          tagPageIndex.set(indiv.tag, p);
          continue;
        }

        // 2) Tabela de Tubos Ranhurados (vários spools por página)
        const tableHits = parseSpoolTableRowsFromPage(visualRows, fullText);
        if (tableHits.length) {
          for (const hit of tableHits) {
            const info = {
              ...hit,
              cadernoId: cad.id,
              cadernoCode: cad.code,
              dhId: cad.dhId || activeDhId,
              page: p,
              numPages: pdfDoc.numPages
            };
            spoolInfoCache.set(hit.tag, mergeSpoolInfo(spoolInfoCache.get(hit.tag), info));
            if (!tagPageIndex.has(hit.tag)) tagPageIndex.set(hit.tag, p);
          }
          continue;
        }

        // 3) Fallback genérico: captura qualquer TAG de 4 dígitos presente na página (ignora capa/notas)
        if (!/NOTAS\s+TUBULA|EXEMPLO.*TAG|EMISS[ÃA]O\s+INICIAL/i.test(fullText)) {
          const rawTags = Array.from(new Set((fullText.match(/\b\d{4}\b/g) || []).filter(t => {
            const n = parseInt(t, 10);
            return !(n >= 2020 && n <= 2035) && t !== '9900' && t !== '3931' && t !== '2000';
          })));
          const dM = fullText.match(/(\d+(?:\s+\d+\/\d+|\/\d+|\.\d+)?)\s*(?:"|''|”|″|POL\.?)/i);
          const lM = fullText.match(/(?:COMP\.?\s*\(?mm\)?|L\s*=)\s*:?\s*([\d.,]{2,6})\b/i);
          for (const rt of rawTags) {
            const tk = normalizeTag(rt);
            if (!tagPageIndex.has(tk)) tagPageIndex.set(tk, p);
            if (!spoolInfoCache.has(tk) && (dM || lM || rawTags.length <= 12)) {
              const diam = dM ? normalizeDiamToken(dM[1]) : '';
              const lenMm = lM ? parseMmNumber(lM[1]) : null;
              const info = {
                tag: tk,
                diameter: diam,
                lengthMm: lenMm,
                lengthMeters: lenMm ? +(lenMm / 1000).toFixed(2) : null,
                qty: null,
                extremidades: '',
                material: '',
                tubes: [],
                connections: [],
                ambiente: '',
                source: 'fallback',
                priority: 15,
                cadernoId: cad.id,
                cadernoCode: cad.code,
                dhId: cad.dhId || activeDhId,
                page: p,
                numPages: pdfDoc.numPages
              };
              spoolInfoCache.set(tk, mergeSpoolInfo(spoolInfoCache.get(tk), info));
            }
          }
        }
      }
      spoolCadernoIndexedKeys.add(fKey);
    } catch (err) {
      console.warn('ProjetosVistas: aviso ao indexar caderno de spools', cad.code, err);
    } finally {
      if (shouldDestroy && pdfDoc && typeof pdfDoc.destroy === 'function') {
        try { await pdfDoc.destroy(); } catch (_) { }
      }
    }
  }

  async function lookupSpoolInfoInCadernos(tag) {
    const cleanTag = normalizeTag(stripTagInstanceSuffix(tag));
    if (!cleanTag) return null;
    if (spoolInfoCache.has(cleanTag)) return spoolInfoCache.get(cleanTag);
    if (spoolLookupInFlight.has(cleanTag)) return spoolLookupInFlight.get(cleanTag);

    const job = (async () => {
      const curPrancha = getPranchasList().find(p => p.id === activePranchaId) || null;
      const ordered = getAllSpoolCadernosPrioritized(curPrancha, cleanTag);
      if (!ordered.length) return null;

      for (const cad of ordered) {
        await indexSpoolCaderno(cad);
        if (spoolInfoCache.has(cleanTag)) {
          return spoolInfoCache.get(cleanTag);
        }
      }
      return spoolInfoCache.get(cleanTag) || null;
    })().finally(() => {
      spoolLookupInFlight.delete(cleanTag);
    });

    spoolLookupInFlight.set(cleanTag, job);
    return job;
  }

  function renderSpoolTechHtml(info, sp) {
    if (!info) return '';
    const diam = info.diameter || sp?.diameter || '';
    const dimStr = info.lengthMm
      ? `${formatMmBr(info.lengthMm)} mm (${(info.lengthMm / 1000).toFixed(2).replace('.', ',')} m)`
      : (info.lengthMeters ? `${Number(info.lengthMeters).toFixed(2).replace('.', ',')} m` : '');
    const cadLabel = info.cadernoCode
      ? `${info.cadernoCode} · Pág. ${info.page}${info.numPages ? `/${info.numPages}` : ''}`
      : '';
    const multiTubesHtml = Array.isArray(info.tubes) && info.tubes.length > 1
      ? info.tubes.map(t => {
        const parts = [t.diameter, t.lengthMm ? `${formatMmBr(t.lengthMm)} mm` : '', t.extremidades ? `(${t.extremidades})` : ''].filter(Boolean);
        return `• ${escHtml(parts.join(' · '))}`;
      }).join('<br>')
      : '';
    const conHtml = Array.isArray(info.connections) && info.connections.length
      ? info.connections.map(c => `• ${escHtml(c)}`).join('<br>')
      : '';
    if (!diam && !dimStr && !info.extremidades && !info.material && !conHtml && !cadLabel && !multiTubesHtml) return '';
    return `
      <div class="pv-sup-tech-title">📐 Especificações do Spool (Caderno)</div>
      <dl class="pv-card-dl pv-sup-tech-dl">
        ${diam ? `<dt>Diâmetro (Ø)</dt><dd><b>${escHtml(diam)}</b></dd>` : ''}
        ${dimStr ? `<dt>Dimensão (L)</dt><dd><b>${escHtml(dimStr)}</b>${info.tubes?.length > 1 ? ' <span style="font-weight:500;color:#64748b;">(total)</span>' : ''}</dd>` : ''}
        ${info.qty && info.qty > 1 ? `<dt>Qtd. Peças</dt><dd><b>${info.qty} un.</b></dd>` : ''}
        ${info.extremidades ? `<dt>Extremidades</dt><dd>${escHtml(info.extremidades)}</dd>` : ''}
        ${multiTubesHtml ? `<dt>Tubos (${info.tubes.length})</dt><dd>${multiTubesHtml}</dd>` : ''}
        ${info.material ? `<dt>Material</dt><dd>${escHtml(info.material)}</dd>` : ''}
        ${conHtml ? `<dt>Conexões</dt><dd>${conHtml}</dd>` : ''}
        ${info.ambiente ? `<dt>Ambiente</dt><dd>${escHtml(info.ambiente)}</dd>` : ''}
        ${cadLabel ? `<dt>Caderno</dt><dd>${escHtml(cadLabel)}</dd>` : ''}
      </dl>
    `;
  }

  function renderSupportTechHtml(info, sp) {
    const diameter = info?.diameter || sp?.diameter || '';
    const structure = Array.isArray(info?.structure) && info.structure.length
      ? info.structure.join(', ')
      : (sp?.structure || '');
    const fixation = Array.isArray(info?.fixation) && info.fixation.length
      ? info.fixation.join(', ')
      : (sp?.fixation || '');
    const envs = Array.isArray(info?.environments) && info.environments.length
      ? info.environments.map(e => `${e.ambiente} (${e.qty})`).join(' · ')
      : '';
    const cadLabel = info?.cadernoCode
      ? `${info.cadernoCode} · Pág. ${info.page}${info.numPages ? `/${info.numPages}` : ''}`
      : (sp?.cadernoCode ? `${sp.cadernoCode}${sp.cadernoPage ? ` · Pág. ${sp.cadernoPage}` : ''}` : '');
    const heightNote = info?.heightNote || sp?.heightNote || '';

    if (!diameter && !structure && !fixation && !envs && !cadLabel && !heightNote) {
      return '';
    }
    return `
      <div class="pv-sup-tech-title">📋 Informações do Caderno</div>
      <dl class="pv-card-dl pv-sup-tech-dl">
        ${cadLabel ? `<dt>Caderno</dt><dd>${escHtml(cadLabel)}</dd>` : ''}
        ${diameter ? `<dt>Tubo (Ø)</dt><dd>${escHtml(diameter)}</dd>` : ''}
        ${structure ? `<dt>Estrutura</dt><dd>${escHtml(structure)}</dd>` : ''}
        ${fixation ? `<dt>Fixação</dt><dd>${escHtml(fixation)}</dd>` : ''}
        ${envs ? `<dt>Qtd. Projeto</dt><dd>${escHtml(envs)}${info?.totalQty ? ` (Total: ${info.totalQty})` : ''}</dd>` : ''}
        ${heightNote ? `<dt>Altura / Nota</dt><dd>${escHtml(heightNote)}</dd>` : ''}
      </dl>
    `;
  }

  function getCadernoPreviewKey(cad) {
    if (!cad) return '';
    const revOv = revOverrides.get(String(cad.id || ''));
    return `${cad.id || ''}::${revOv?.updatedAt || cad.updatedAt || cad.file || cad.code || ''}::${revOv?.pages || cad.pages || 0}`;
  }

  function supportCodeLooseKey(raw) {
    const norm = normalizeSupportCode(raw);
    const m = norm.match(/^([A-Z]{2,3})-0*(\d+[A-Z]?)$/);
    return m ? `${m[1]}-${m[2]}` : norm;
  }

  function getCachedSupportInfo(baseCode) {
    const norm = normalizeSupportCode(baseCode);
    if (!norm) return null;
    if (supportInfoCache.has(norm)) return supportInfoCache.get(norm);
    const loose = supportCodeLooseKey(norm);
    for (const [k, v] of supportInfoCache.entries()) {
      if (supportCodeLooseKey(k) === loose) return v;
    }
    return null;
  }

  function findCadernoDocForPreview(cadernoId, cadernoCode, isSup) {
    const primaryList = isSup ? getAllSupportCadernosPrioritized() : getAllSpoolCadernosPrioritized();
    const fallbackList = customDocs || [];
    const searchPools = [primaryList, fallbackList];
    if (cadernoId) {
      for (const pool of searchPools) {
        const byId = pool.find(c => String(c.id) === String(cadernoId));
        if (byId) return byId;
      }
    }
    if (cadernoCode) {
      const cleanCode = (s) => String(s || '').replace(/\.pdf$/i, '').trim().toUpperCase();
      const normCode = cleanCode(cadernoCode);
      const baseNorm = cleanCode(stripCopySuffix(normCode));
      const grpKey = extractDocGroupKey(normCode);
      for (const pool of searchPools) {
        const byExact = pool.find(c => cleanCode(c.code) === normCode);
        if (byExact) return byExact;
      }
      for (const pool of searchPools) {
        const byBase = pool.find(c => cleanCode(stripCopySuffix(c.code)) === baseNorm);
        if (byBase) return byBase;
      }
      if (grpKey) {
        for (const pool of searchPools) {
          const byGrp = pool.find(c => extractDocGroupKey(c.code) === grpKey);
          if (byGrp) return byGrp;
        }
      }
    }
    return null;
  }

  async function getPreviewPdfDoc(cad) {
    if (!cad) return null;
    if (cadernoPdfDoc && activeCadernoId && cad.id === activeCadernoId) {
      return cadernoPdfDoc;
    }
    const fKey = getCadernoPreviewKey(cad);
    if (tagPreviewPdfCache.has(fKey)) {
      const hit = tagPreviewPdfCache.get(fKey);
      tagPreviewPdfCache.delete(fKey);
      tagPreviewPdfCache.set(fKey, hit);
      return hit;
    }
    const pdfjs = await ensurePdfJs();
    const doc = await loadPdfDocument(pdfjs, cad);
    tagPreviewPdfCache.set(fKey, doc);
    while (tagPreviewPdfCache.size > 3) {
      const oldestKey = tagPreviewPdfCache.keys().next().value;
      const oldestDoc = tagPreviewPdfCache.get(oldestKey);
      tagPreviewPdfCache.delete(oldestKey);
      if (oldestDoc && oldestDoc !== cadernoPdfDoc && typeof oldestDoc.destroy === 'function') {
        try { oldestDoc.destroy(); } catch (_) { }
      }
    }
    return doc;
  }

  async function renderCadernoPagePreviewDataUrl(cad, pageNum, targetWidthPx = 680) {
    const pNum = Math.max(1, parseInt(pageNum, 10) || 1);
    const fKey = getCadernoPreviewKey(cad);
    const cacheKey = `${fKey}::p${pNum}::w${targetWidthPx}`;
    if (tagPreviewImgCache.has(cacheKey)) {
      const hit = tagPreviewImgCache.get(cacheKey);
      tagPreviewImgCache.delete(cacheKey);
      tagPreviewImgCache.set(cacheKey, hit);
      return hit;
    }

    const pdfDoc = await getPreviewPdfDoc(cad);
    if (!pdfDoc || pNum > pdfDoc.numPages) return null;

    const page = await pdfDoc.getPage(pNum);
    const vp1 = page.getViewport({ scale: 1 });
    const maxSide = Math.max(targetWidthPx * 1.4, 2200);
    const desiredScale = targetWidthPx / Math.max(vp1.width, 1);
    const cappedScale = Math.min(desiredScale, maxSide / Math.max(vp1.width, vp1.height, 1));
    const vp = page.getViewport({ scale: Math.max(0.25, cappedScale) });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;

    const result = {
      dataUrl: canvas.toDataURL('image/png'),
      numPages: pdfDoc.numPages,
      width: canvas.width,
      height: canvas.height
    };
    canvas.width = 1;
    canvas.height = 1;

    tagPreviewImgCache.set(cacheKey, result);
    while (tagPreviewImgCache.size > 60) {
      const oldestKey = tagPreviewImgCache.keys().next().value;
      tagPreviewImgCache.delete(oldestKey);
    }
    return result;
  }

  let supportTypeModalToken = 0;

  function closeSupportTypeModal() {
    const el = document.getElementById('pvSupportTypeModal');
    if (el) {
      if (typeof el._pvCleanup === 'function') {
        try { el._pvCleanup(); } catch (_) { }
      }
      el.remove();
    }
  }

  async function openSupportTypeModal(code, context = {}) {
    const baseCode = normalizeSupportCode(String(code || '').replace(/\s*#\d+$/, ''));
    if (!baseCode) return;

    closeTagDrawingLightbox();
    closeSupportTypeModal();
    const token = ++supportTypeModalToken;

    const sampleItem = context.sampleItem || null;
    const sectorName = context.sectorName || '';
    const dhLabel = context.dhLabel || context.dhCode || '';
    const dhCode = context.dhCode && context.dhCode !== 'ALL' ? context.dhCode : (sampleItem?.dh || '');
    const fixedQty = Number(context.fixed) || 0;
    const movableQty = Number(context.movable) || 0;
    const totalQty = Number(context.total) || (fixedQty + movableQty);
    const dhTotal = Number(context.dhTotal) || 0;
    const classBadgeHtml = fixedQty && movableQty
      ? '<span class="spool-sup-class-pill mixed">🔒↔️ Fixo / Móvel</span>'
      : (movableQty
        ? '<span class="spool-sup-class-pill movable">↔️ Móvel</span>'
        : '<span class="spool-sup-class-pill fixed">🔒 Fixo</span>');

    const statusPills = [
      { key: 'pending', label: 'Pendente', icon: '⚪', val: Number(context.pending) || 0, cls: 'st-pending' },
      { key: 'received', label: 'Recebido', icon: '🟡', val: Number(context.received) || 0, cls: 'st-received' },
      { key: 'installed', label: 'Instalado', icon: '🟢', val: Number(context.installed) || 0, cls: 'st-installed' },
      { key: 'rejected', label: 'Reprovado', icon: '🔴', val: Number(context.rejected) || 0, cls: 'st-rejected' },
      { key: 'returned', label: 'Devolvido', icon: '↩️', val: Number(context.returned) || 0, cls: 'st-returned' }
    ].filter(s => s.val > 0);

    const environments = Array.isArray(context.environments) ? context.environments.filter(Boolean) : [];
    const cadernosList = Array.isArray(context.cadernos) ? context.cadernos.filter(Boolean) : [];
    const initialSubParts = [sectorName, dhLabel].filter(Boolean);
    const cachedInfo = getCachedSupportInfo(baseCode);
    const initialTechHtml = renderSupportTechHtml(cachedInfo, sampleItem);

    let zoomPct = 100;
    let activeCad = null;
    let activePageNum = 1;
    let baseFitW = 0;
    let ultraHdRequested = false;

    const overlay = document.createElement('div');
    overlay.id = 'pvSupportTypeModal';
    overlay.className = 'pv-drawing-lightbox pv-sup-type-modal';
    overlay.innerHTML = `
      <div class="pv-drawing-lb-card pv-sup-modal-card" role="dialog" aria-modal="true" aria-label="Ficha e desenho do suporte ${escHtml(baseCode)}">
        <div class="pv-drawing-lb-head">
          <div class="pv-sup-modal-title-group">
            <strong>🔩 Suporte ${escHtml(baseCode)}</strong>
            ${classBadgeHtml}
            <span id="pvSupModalSub" class="pv-drawing-lb-sub">${escHtml(initialSubParts.join(' · ') || 'Caderno de Suportes')}</span>
          </div>
          <div class="pv-drawing-lb-tools">
            <button type="button" class="pv-btn" id="pvSupZoomOut" title="Reduzir zoom">−</button>
            <span id="pvSupZoomLbl" class="pv-drawing-lb-zoom-lbl">100%</span>
            <button type="button" class="pv-btn" id="pvSupZoomIn" title="Ampliar zoom">+</button>
            <button type="button" class="pv-btn" id="pvSupZoomReset" title="Ajustar à tela">Ajustar</button>
            <button type="button" class="pv-btn" id="pvSupPrintPage" title="Imprimir esta página em alta resolução" hidden>🖨️ Imprimir</button>
            <button type="button" class="pv-btn" id="pvSupDownloadPage" title="Baixar esta página em PDF" hidden>⬇️ Baixar</button>
            <button type="button" class="pv-btn primary" id="pvSupOpenCad" hidden>📑 Abrir no Caderno</button>
            <button type="button" class="pv-card-x" id="pvSupClose" aria-label="Fechar">×</button>
          </div>
        </div>
        <div class="pv-sup-modal-body">
          <aside class="pv-sup-modal-side">
            <div class="pv-sup-modal-section">
              <div class="pv-sup-tech-title">📊 Resumo no Controle</div>
              <dl class="pv-card-dl pv-sup-tech-dl">
                ${sectorName ? `<dt>Setor</dt><dd><b>${escHtml(sectorName)}</b></dd>` : ''}
                ${dhLabel ? `<dt>Data Hall</dt><dd>${escHtml(dhLabel)}</dd>` : ''}
                ${totalQty > 0 ? `<dt>Quantidade</dt><dd><b>${totalQty} un.</b>${dhTotal > totalQty ? ` <span class="pv-sup-modal-muted">(${dhTotal} no DH)</span>` : ''}</dd>` : ''}
                ${environments.length ? `<dt>Ambientes</dt><dd>${escHtml(environments.slice(0, 6).join(' · '))}${environments.length > 6 ? ` (+${environments.length - 6})` : ''}</dd>` : ''}
                ${cadernosList.length ? `<dt>Prancha / Ref.</dt><dd>${escHtml(cadernosList.slice(0, 3).join(', '))}${cadernosList.length > 3 ? '…' : ''}</dd>` : ''}
              </dl>
              ${statusPills.length ? `
                <div class="pv-sup-modal-status-pills">
                  ${statusPills.map(s => `<span class="pv-sup-modal-pill ${s.cls}">${s.icon} ${s.label}: <b>${s.val}</b></span>`).join('')}
                </div>
              ` : ''}
            </div>
            <div id="pvSupModalTech" class="pv-sup-modal-section">
              ${initialTechHtml || `<div class="pv-sup-tech-title">📋 Informações do Caderno</div><div class="pv-sup-tech-loading">⏳ Localizando ficha técnica de ${escHtml(baseCode)} no caderno…</div>`}
            </div>
          </aside>
          <div class="pv-drawing-lb-stage pv-sup-modal-stage" id="pvSupModalStage">
            <div id="pvSupModalLoading" class="pv-drawing-loading pv-sup-modal-loading">⏳ Localizando página de <b>${escHtml(baseCode)}</b> no caderno de suportes…</div>
            <img id="pvSupModalImg" class="pv-drawing-lb-img" alt="Página do caderno — Suporte ${escHtml(baseCode)}" hidden />
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const stageEl = overlay.querySelector('#pvSupModalStage');
    const imgEl = overlay.querySelector('#pvSupModalImg');
    const lblEl = overlay.querySelector('#pvSupZoomLbl');
    const subEl = overlay.querySelector('#pvSupModalSub');
    const printPageBtn = overlay.querySelector('#pvSupPrintPage');
    const downloadPageBtn = overlay.querySelector('#pvSupDownloadPage');
    const openCadBtn = overlay.querySelector('#pvSupOpenCad');
    const techEl = overlay.querySelector('#pvSupModalTech');
    if (imgEl) imgEl.draggable = false;

    const ensureBaseFitWidth = () => {
      if (baseFitW > 80) return baseFitW;
      if (imgEl && !imgEl.hidden && imgEl.clientWidth > 80) {
        baseFitW = imgEl.clientWidth;
      } else if (stageEl) {
        baseFitW = Math.max(320, Math.round(stageEl.clientWidth * 0.72));
      }
      return baseFitW || 560;
    };

    const maybeLoadUltraHd = () => {
      if (ultraHdRequested || zoomPct < 180 || !activeCad) return;
      ultraHdRequested = true;
      renderCadernoPagePreviewDataUrl(activeCad, activePageNum, 2600).then(uhd => {
        if (uhd?.dataUrl && token === supportTypeModalToken && document.body.contains(overlay) && imgEl) {
          imgEl.src = uhd.dataUrl;
        }
      }).catch(() => { });
    };

    const applyZoom = (nextZoom, focusClientX = null, focusClientY = null) => {
      if (!imgEl || imgEl.hidden || !stageEl) return;
      const clamped = Math.max(50, Math.min(500, Math.round(nextZoom)));
      const fitW = ensureBaseFitWidth();
      const prevRect = imgEl.getBoundingClientRect();
      const stageRect = stageEl.getBoundingClientRect();
      const relX = (focusClientX !== null && prevRect.width > 0)
        ? (focusClientX - prevRect.left) / prevRect.width
        : 0.5;
      const relY = (focusClientY !== null && prevRect.height > 0)
        ? (focusClientY - prevRect.top) / prevRect.height
        : 0.5;
      const anchorViewX = focusClientX !== null ? (focusClientX - stageRect.left) : (stageRect.width * 0.5);
      const anchorViewY = focusClientY !== null ? (focusClientY - stageRect.top) : (stageRect.height * 0.5);

      zoomPct = clamped;
      if (zoomPct === 100) {
        imgEl.style.width = '';
        imgEl.style.maxWidth = '100%';
        imgEl.style.maxHeight = '100%';
        stageEl.classList.remove('is-zoomed');
        stageEl.scrollLeft = 0;
        stageEl.scrollTop = 0;
      } else {
        imgEl.style.maxWidth = 'none';
        imgEl.style.maxHeight = 'none';
        imgEl.style.width = `${Math.max(180, Math.round(fitW * (zoomPct / 100)))}px`;
        stageEl.classList.toggle('is-zoomed', zoomPct > 100);
        requestAnimationFrame(() => {
          const newW = imgEl.offsetWidth || 1;
          const newH = imgEl.offsetHeight || 1;
          stageEl.scrollLeft = Math.max(0, imgEl.offsetLeft + relX * newW - anchorViewX);
          stageEl.scrollTop = Math.max(0, imgEl.offsetTop + relY * newH - anchorViewY);
        });
      }
      if (lblEl) lblEl.textContent = `${zoomPct}%`;
      maybeLoadUltraHd();
    };

    let dragging = false;
    let dragStartX = 0, dragStartY = 0, startScrollL = 0, startScrollT = 0;
    const onMouseMove = (ev) => {
      if (!dragging || !stageEl) return;
      stageEl.scrollLeft = startScrollL - (ev.clientX - dragStartX);
      stageEl.scrollTop = startScrollT - (ev.clientY - dragStartY);
    };
    const onMouseUp = () => {
      if (!dragging) return;
      dragging = false;
      if (stageEl) stageEl.classList.remove('is-dragging');
    };
    const onKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        closeSupportTypeModal();
      } else if (ev.key === '+' || ev.key === '=') {
        ev.preventDefault();
        applyZoom(zoomPct * 1.25);
      } else if (ev.key === '-' || ev.key === '_') {
        ev.preventDefault();
        applyZoom(zoomPct / 1.25);
      } else if (ev.key === '0') {
        ev.preventDefault();
        applyZoom(100);
      }
    };

    overlay._pvCleanup = () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    if (stageEl) {
      stageEl.addEventListener('wheel', (ev) => {
        if (!imgEl || imgEl.hidden) return;
        ev.preventDefault();
        const factor = ev.deltaY < 0 ? 1.18 : (1 / 1.18);
        applyZoom(zoomPct * factor, ev.clientX, ev.clientY);
      }, { passive: false });

      stageEl.addEventListener('dblclick', (ev) => {
        if (!imgEl || imgEl.hidden) return;
        ev.preventDefault();
        if (zoomPct <= 110) applyZoom(240, ev.clientX, ev.clientY);
        else applyZoom(100);
      });

      stageEl.addEventListener('mousedown', (ev) => {
        if (ev.button !== 0 || zoomPct <= 100 || !imgEl || imgEl.hidden) return;
        dragging = true;
        dragStartX = ev.clientX;
        dragStartY = ev.clientY;
        startScrollL = stageEl.scrollLeft;
        startScrollT = stageEl.scrollTop;
        stageEl.classList.add('is-dragging');
        ev.preventDefault();
      });

      let pinchStartDist = 0;
      let pinchStartZoom = 100;
      stageEl.addEventListener('touchstart', (ev) => {
        if (ev.touches.length === 2) {
          pinchStartDist = Math.hypot(
            ev.touches[0].clientX - ev.touches[1].clientX,
            ev.touches[0].clientY - ev.touches[1].clientY
          );
          pinchStartZoom = zoomPct;
        }
      }, { passive: true });
      stageEl.addEventListener('touchmove', (ev) => {
        if (ev.touches.length === 2 && pinchStartDist > 10 && imgEl && !imgEl.hidden) {
          ev.preventDefault();
          const dist = Math.hypot(
            ev.touches[0].clientX - ev.touches[1].clientX,
            ev.touches[0].clientY - ev.touches[1].clientY
          );
          const midX = (ev.touches[0].clientX + ev.touches[1].clientX) * 0.5;
          const midY = (ev.touches[0].clientY + ev.touches[1].clientY) * 0.5;
          applyZoom(pinchStartZoom * (dist / pinchStartDist), midX, midY);
        }
      }, { passive: false });
    }

    overlay.querySelector('#pvSupClose').onclick = closeSupportTypeModal;
    overlay.addEventListener('click', (ev) => { if (ev.target === overlay) closeSupportTypeModal(); });
    overlay.querySelector('#pvSupZoomIn').onclick = () => applyZoom(zoomPct * 1.28);
    overlay.querySelector('#pvSupZoomOut').onclick = () => applyZoom(zoomPct / 1.28);
    overlay.querySelector('#pvSupZoomReset').onclick = () => applyZoom(100);

    try {
      await ensureCatalog();
      const dhs = catalog?.dhs || [];
      if (dhCode) {
        const match = dhs.find(d => d.dhCode === dhCode);
        if (match) activeDhId = match.id;
      }
      if (!activeDhId && dhs.length) activeDhId = dhs[0].id;
      await Promise.all(dhs.filter(d => d.manifestUrl).map(d => ensureManifest(d.id).catch(() => null)));
      if (!customDocs.length) {
        try { await loadCustomDocsFromIdb(); } catch (_) { }
        try { await pullCustomDocsRemote({ silent: true }); } catch (_) { }
      }
      if (token !== supportTypeModalToken || !document.body.contains(overlay)) return;

      let info = getCachedSupportInfo(baseCode);
      if (!info) {
        info = await lookupSupportInfoInCadernos(baseCode, { silent: true });
      }
      if (token !== supportTypeModalToken || !document.body.contains(overlay)) return;

      const effectiveInfo = info || (sampleItem?.cadernoCode && sampleItem?.cadernoPage
        ? { cadernoCode: sampleItem.cadernoCode, page: sampleItem.cadernoPage }
        : null);
      const cad = effectiveInfo
        ? findCadernoDocForPreview(effectiveInfo.cadernoId, effectiveInfo.cadernoCode, true)
        : null;

      if (techEl) {
        const resolvedTech = renderSupportTechHtml(info, sampleItem);
        if (resolvedTech) {
          techEl.innerHTML = resolvedTech;
        } else if (info?.cadernoCode) {
          techEl.innerHTML = `<div class="pv-sup-tech-title">📋 Informações do Caderno</div><div class="pv-sup-tech-loading">Localizado em <b>${escHtml(info.cadernoCode)}</b> · Pág. ${info.page}.</div>`;
        } else {
          techEl.innerHTML = `<div class="pv-sup-tech-title">📋 Informações do Caderno</div><div class="pv-sup-tech-loading">Ficha técnica de <b>${escHtml(baseCode)}</b> não encontrada nos cadernos carregados.</div>`;
        }
      }

      if (cad && effectiveInfo?.page) {
        activeCad = cad;
        activePageNum = parseInt(effectiveInfo.page, 10) || 1;
        const totalP = effectiveInfo.numPages || cad.pages || '';
        const subParts = [
          sectorName,
          dhLabel,
          `${cad.code} · Pág. ${activePageNum}${totalP ? `/${totalP}` : ''}`
        ].filter(Boolean);
        if (subEl) subEl.textContent = subParts.join(' · ');
        if (printPageBtn) {
          printPageBtn.hidden = false;
          printPageBtn.onclick = () => printCadernoPageByDoc(cad, activePageNum, `Suporte ${baseCode} - ${cad.code} - Pág. ${activePageNum}`);
        }
        if (downloadPageBtn) {
          downloadPageBtn.hidden = false;
          downloadPageBtn.onclick = () => downloadCadernoPagePdf(cad, activePageNum, `Suporte_${baseCode}_${cad.code}_Pag_${activePageNum}`);
        }
        if (openCadBtn) {
          openCadBtn.hidden = false;
          openCadBtn.onclick = () => {
            closeSupportTypeModal();
            window.ProjetosVistas?.openSupportInCaderno?.(baseCode, dhCode);
          };
        }

        const loadingEl = overlay.querySelector('#pvSupModalLoading');
        if (loadingEl) {
          loadingEl.innerHTML = `⏳ Renderizando página <b>${activePageNum}</b> de <b>${escHtml(cad.code)}</b>…`;
        }

        const rendered = await renderCadernoPagePreviewDataUrl(cad, activePageNum, 1550);
        if (token !== supportTypeModalToken || !document.body.contains(overlay)) return;

        if (rendered?.dataUrl && imgEl) {
          if (loadingEl) loadingEl.remove();
          if (rendered.numPages && subEl && !totalP) {
            subEl.textContent = [sectorName, dhLabel, `${cad.code} · Pág. ${activePageNum}/${rendered.numPages}`].filter(Boolean).join(' · ');
          }
          imgEl.hidden = false;
          imgEl.src = rendered.dataUrl;
          imgEl.onload = () => {
            if (zoomPct === 100 && imgEl.clientWidth > 80) baseFitW = imgEl.clientWidth;
          };
          return;
        }
      }

      // Não encontrou o PDF/página nos cadernos carregados
      const supCads = getAllSupportCadernosPrioritized();
      const cadNames = supCads.map(c => c.code).slice(0, 5).join(', ');
      const loadingEl = overlay.querySelector('#pvSupModalLoading');
      if (loadingEl) {
        loadingEl.className = 'pv-sup-modal-empty';
        loadingEl.innerHTML = `
          <div style="font-size:32px;margin-bottom:8px;">📄</div>
          <strong>Página do caderno não encontrada para ${escHtml(baseCode)}</strong>
          <p>${supCads.length
            ? `Verificados ${supCads.length} caderno(s) de suportes carregado(s)${cadNames ? ` (${escHtml(cadNames)}${supCads.length > 5 ? '…' : ''})` : ''}.`
            : 'Nenhum caderno de suportes (DF-SUP) está carregado no momento.'}</p>
          <p class="pv-sup-modal-muted">Suba o caderno <b>DF-SUP</b> correspondente em <b>📐 Projetos 2D / 3D → Cadernos de Suportes</b> para visualizar o desenho aqui automaticamente.</p>
          <button type="button" class="pv-btn primary" id="pvSupOpenProjectsBtn" style="margin-top:8px;">📐 Abrir Cadernos de Suportes</button>
        `;
        const btn = loadingEl.querySelector('#pvSupOpenProjectsBtn');
        if (btn) {
          btn.onclick = () => {
            closeSupportTypeModal();
            window.ProjetosVistas?.openSupportInCaderno?.(baseCode, dhCode);
          };
        }
      }
    } catch (err) {
      console.warn('ProjetosVistas: erro ao abrir ficha/desenho do tipo de suporte', baseCode, err);
      const loadingEl = overlay.querySelector('#pvSupModalLoading');
      if (loadingEl && document.body.contains(overlay)) {
        loadingEl.innerHTML = `⚠️ Não foi possível carregar a página do caderno para <b>${escHtml(baseCode)}</b>.`;
      }
    }
  }

  function closeTagDrawingLightbox() {
    const lb = document.getElementById('pvDrawingLightbox');
    if (lb) lb.remove();
  }

  async function openTagDrawingLightbox({ cad, pageNum, numPages, tag, isSup, initialDataUrl }) {
    closeTagDrawingLightbox();
    let zoomPct = 100;
    const titleLabel = `${isSup ? '🔩 Suporte' : '🧵 Spool TAG'} ${tag}`;
    const subLabel = `${cad.code} · Pág. ${pageNum}${numPages ? `/${numPages}` : ''}`;

    const overlay = document.createElement('div');
    overlay.id = 'pvDrawingLightbox';
    overlay.className = 'pv-drawing-lightbox';
    overlay.innerHTML = `
      <div class="pv-drawing-lb-card" role="dialog" aria-modal="true" aria-label="Desenho ${escHtml(tag)}">
        <div class="pv-drawing-lb-head">
          <div>
            <strong>📐 ${escHtml(titleLabel)}</strong>
            <span class="pv-drawing-lb-sub">${escHtml(subLabel)}</span>
          </div>
          <div class="pv-drawing-lb-tools">
            <button type="button" class="pv-btn" id="pvLbZoomOut" title="Reduzir">−</button>
            <span id="pvLbZoomLbl" class="pv-drawing-lb-zoom-lbl">100%</span>
            <button type="button" class="pv-btn" id="pvLbZoomIn" title="Ampliar">+</button>
            <button type="button" class="pv-btn" id="pvLbZoomReset" title="Ajustar">Ajustar</button>
            <button type="button" class="pv-btn" id="pvLbPrint" title="Imprimir esta página em alta resolução">🖨️ Imprimir</button>
            <button type="button" class="pv-btn" id="pvLbDownload" title="Baixar esta página em PDF">⬇️ Baixar</button>
            <button type="button" class="pv-btn primary" id="pvLbOpenCad">📑 Abrir no Caderno</button>
            <button type="button" class="pv-card-x" id="pvLbClose" aria-label="Fechar">×</button>
          </div>
        </div>
        <div class="pv-drawing-lb-stage" id="pvLbStage">
          ${initialDataUrl ? `<img id="pvLbImg" class="pv-drawing-lb-img" src="${initialDataUrl}" alt="Desenho ${escHtml(tag)}" />` : `<div id="pvLbLoading" class="pv-drawing-loading" style="min-width:240px;">⏳ Carregando página ${pageNum} em alta resolução…</div><img id="pvLbImg" class="pv-drawing-lb-img" alt="Desenho ${escHtml(tag)}" hidden />`}
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const stageEl = overlay.querySelector('#pvLbStage');
    const imgEl = overlay.querySelector('#pvLbImg');
    const lblEl = overlay.querySelector('#pvLbZoomLbl');
    if (imgEl) imgEl.draggable = false;

    let baseFitW = 0;
    let ultraHdRequested = false;
    const ensureBaseFitWidth = () => {
      if (baseFitW > 80) return baseFitW;
      if (imgEl && !imgEl.hidden && imgEl.clientWidth > 80) {
        baseFitW = imgEl.clientWidth;
      } else if (stageEl) {
        baseFitW = Math.max(320, Math.round(stageEl.clientWidth * 0.55));
      }
      return baseFitW || 520;
    };

    const maybeLoadUltraHd = () => {
      if (ultraHdRequested || zoomPct < 180) return;
      ultraHdRequested = true;
      renderCadernoPagePreviewDataUrl(cad, pageNum, 2600).then(uhd => {
        if (uhd?.dataUrl && document.body.contains(overlay) && imgEl) {
          imgEl.src = uhd.dataUrl;
        }
      }).catch(() => { });
    };

    const applyLbZoom = (nextZoom, focusClientX = null, focusClientY = null) => {
      if (!imgEl || !stageEl) return;
      const clamped = Math.max(50, Math.min(500, Math.round(nextZoom)));
      const fitW = ensureBaseFitWidth();
      const prevRect = imgEl.getBoundingClientRect();
      const stageRect = stageEl.getBoundingClientRect();
      const relX = (focusClientX !== null && prevRect.width > 0)
        ? (focusClientX - prevRect.left) / prevRect.width
        : 0.5;
      const relY = (focusClientY !== null && prevRect.height > 0)
        ? (focusClientY - prevRect.top) / prevRect.height
        : 0.5;
      const anchorViewX = focusClientX !== null ? (focusClientX - stageRect.left) : (stageRect.width * 0.5);
      const anchorViewY = focusClientY !== null ? (focusClientY - stageRect.top) : (stageRect.height * 0.5);

      zoomPct = clamped;
      if (zoomPct === 100) {
        imgEl.style.width = '';
        imgEl.style.maxWidth = '100%';
        imgEl.style.maxHeight = '100%';
        stageEl.classList.remove('is-zoomed');
        stageEl.scrollLeft = 0;
        stageEl.scrollTop = 0;
      } else {
        imgEl.style.maxWidth = 'none';
        imgEl.style.maxHeight = 'none';
        imgEl.style.width = `${Math.max(180, Math.round(fitW * (zoomPct / 100)))}px`;
        stageEl.classList.toggle('is-zoomed', zoomPct > 100);
        requestAnimationFrame(() => {
          const newW = imgEl.offsetWidth || 1;
          const newH = imgEl.offsetHeight || 1;
          stageEl.scrollLeft = Math.max(0, imgEl.offsetLeft + relX * newW - anchorViewX);
          stageEl.scrollTop = Math.max(0, imgEl.offsetTop + relY * newH - anchorViewY);
        });
      }
      if (lblEl) lblEl.textContent = `${zoomPct}%`;
      maybeLoadUltraHd();
    };

    const onKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        doClose();
      } else if (ev.key === '+' || ev.key === '=') {
        ev.preventDefault();
        applyLbZoom(zoomPct * 1.25);
      } else if (ev.key === '-' || ev.key === '_') {
        ev.preventDefault();
        applyLbZoom(zoomPct / 1.25);
      } else if (ev.key === '0') {
        ev.preventDefault();
        applyLbZoom(100);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    const doClose = () => {
      document.removeEventListener('keydown', onKeyDown);
      closeTagDrawingLightbox();
    };

    // Zoom com a rodinha do mouse focado no cursor
    if (stageEl) {
      stageEl.addEventListener('wheel', (ev) => {
        ev.preventDefault();
        const factor = ev.deltaY < 0 ? 1.18 : (1 / 1.18);
        applyLbZoom(zoomPct * factor, ev.clientX, ev.clientY);
      }, { passive: false });

      // Duplo clique alterna entre Ajustar (100%) e Zoom 240% no ponto clicado
      stageEl.addEventListener('dblclick', (ev) => {
        ev.preventDefault();
        if (zoomPct <= 110) applyLbZoom(240, ev.clientX, ev.clientY);
        else applyLbZoom(100);
      });

      // Arrastar com o mouse para mover o desenho ampliado
      let dragging = false;
      let dragStartX = 0, dragStartY = 0, startScrollL = 0, startScrollT = 0;
      stageEl.addEventListener('mousedown', (ev) => {
        if (ev.button !== 0 || zoomPct <= 100) return;
        dragging = true;
        dragStartX = ev.clientX;
        dragStartY = ev.clientY;
        startScrollL = stageEl.scrollLeft;
        startScrollT = stageEl.scrollTop;
        stageEl.classList.add('is-dragging');
        ev.preventDefault();
      });
      const onMouseMove = (ev) => {
        if (!dragging) return;
        stageEl.scrollLeft = startScrollL - (ev.clientX - dragStartX);
        stageEl.scrollTop = startScrollT - (ev.clientY - dragStartY);
      };
      const onMouseUp = () => {
        if (!dragging) return;
        dragging = false;
        stageEl.classList.remove('is-dragging');
      };
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);

      // Pinça (pinch-to-zoom) em telas sensíveis ao toque
      let pinchStartDist = 0;
      let pinchStartZoom = 100;
      stageEl.addEventListener('touchstart', (ev) => {
        if (ev.touches.length === 2) {
          pinchStartDist = Math.hypot(
            ev.touches[0].clientX - ev.touches[1].clientX,
            ev.touches[0].clientY - ev.touches[1].clientY
          );
          pinchStartZoom = zoomPct;
        }
      }, { passive: true });
      stageEl.addEventListener('touchmove', (ev) => {
        if (ev.touches.length === 2 && pinchStartDist > 10) {
          ev.preventDefault();
          const dist = Math.hypot(
            ev.touches[0].clientX - ev.touches[1].clientX,
            ev.touches[0].clientY - ev.touches[1].clientY
          );
          const midX = (ev.touches[0].clientX + ev.touches[1].clientX) * 0.5;
          const midY = (ev.touches[0].clientY + ev.touches[1].clientY) * 0.5;
          applyLbZoom(pinchStartZoom * (dist / pinchStartDist), midX, midY);
        }
      }, { passive: false });

      const origClose = doClose;
      overlay.querySelector('#pvLbClose').onclick = () => {
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        origClose();
      };
      overlay.addEventListener('click', (ev) => {
        if (ev.target === overlay) {
          window.removeEventListener('mousemove', onMouseMove);
          window.removeEventListener('mouseup', onMouseUp);
          origClose();
        }
      });
    } else {
      overlay.querySelector('#pvLbClose').onclick = doClose;
      overlay.addEventListener('click', (ev) => { if (ev.target === overlay) doClose(); });
    }

    overlay.querySelector('#pvLbZoomIn').onclick = () => applyLbZoom(zoomPct * 1.28);
    overlay.querySelector('#pvLbZoomOut').onclick = () => applyLbZoom(zoomPct / 1.28);
    overlay.querySelector('#pvLbZoomReset').onclick = () => applyLbZoom(100);
    if (overlay.querySelector('#pvLbPrint')) {
      overlay.querySelector('#pvLbPrint').onclick = () => printCadernoPageByDoc(cad, pageNum, `${tag} - ${cad.code} - Pág. ${pageNum}`);
    }
    if (overlay.querySelector('#pvLbDownload')) {
      overlay.querySelector('#pvLbDownload').onclick = () => downloadCadernoPagePdf(cad, pageNum, `${tag}_${cad.code}_Pag_${pageNum}`);
    }
    overlay.querySelector('#pvLbOpenCad').onclick = () => {
      doClose();
      openCadernoAtTag(cad.id, tag);
    };

    try {
      const hi = await renderCadernoPagePreviewDataUrl(cad, pageNum, 1650);
      if (hi?.dataUrl && document.body.contains(overlay) && imgEl) {
        const loadingEl = overlay.querySelector('#pvLbLoading');
        if (loadingEl) loadingEl.remove();
        imgEl.hidden = false;
        imgEl.src = hi.dataUrl;
        imgEl.onload = () => {
          if (zoomPct === 100 && imgEl.clientWidth > 80) baseFitW = imgEl.clientWidth;
        };
      }
    } catch (_) { }
  }

  function renderStraightPipeSvg(info, tag) {
    const baseTag = stripTagInstanceSuffix(tag);
    const diam = info?.diameter || '—';
    const lenMmTxt = info?.lengthMm ? `${formatMmBr(info.lengthMm)} mm` : '';
    const lenMTxt = info?.lengthMm
      ? `(${(info.lengthMm / 1000).toFixed(2).replace('.', ',')} m)`
      : (info?.lengthMeters ? `${Number(info.lengthMeters).toFixed(2).replace('.', ',')} m` : '');
    const dimLabel = [lenMmTxt, lenMTxt].filter(Boolean).join(' ') || 'Comprimento conf. tabela';
    const extRaw = String(info?.extremidades || 'Ranhurado').trim();
    const isGrooved = /ranhur|groov|victaulic/i.test(extRaw) || !extRaw;
    const isFlanged = /flang/i.test(extRaw);
    const qtyTxt = info?.qty && info.qty > 1 ? ` · ${info.qty} un.` : '';

    return `
      <svg class="pv-pipe-svg" viewBox="0 0 320 148" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Desenho esquemático tubo reto TAG ${escHtml(baseTag)}">
        <defs>
          <linearGradient id="pvPipeGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#e2e8f0" />
            <stop offset="28%" stop-color="#f8fafc" />
            <stop offset="62%" stop-color="#cbd5e1" />
            <stop offset="100%" stop-color="#94a3b8" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="320" height="148" fill="#ffffff" />
        <!-- Cota de comprimento (topo) -->
        <line x1="48" y1="24" x2="48" y2="56" stroke="#64748b" stroke-width="1" stroke-dasharray="2,2" />
        <line x1="272" y1="24" x2="272" y2="56" stroke="#64748b" stroke-width="1" stroke-dasharray="2,2" />
        <line x1="50" y1="30" x2="270" y2="30" stroke="#0f766e" stroke-width="1.4" />
        <polygon points="48,30 56,26.5 56,33.5" fill="#0f766e" />
        <polygon points="272,30 264,26.5 264,33.5" fill="#0f766e" />
        <rect x="92" y="13" width="136" height="18" rx="4" fill="#f0fdfa" stroke="#99f6e4" stroke-width="1" />
        <text x="160" y="25.5" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="10.5" font-weight="800" fill="#0f766e">L = ${escHtml(dimLabel)}</text>

        <!-- Corpo do tubo -->
        <rect x="48" y="56" width="224" height="40" rx="2" fill="url(#pvPipeGrad)" stroke="#334155" stroke-width="1.8" />
        <!-- Linha de centro -->
        <line x1="36" y1="76" x2="284" y2="76" stroke="#0ea5e9" stroke-width="0.9" stroke-dasharray="10,4,2,4" />

        ${isGrooved ? `
          <!-- Ranhuras (extremidades ranhuradas) -->
          <rect x="57" y="55" width="4.5" height="42" fill="#475569" />
          <rect x="258.5" y="55" width="4.5" height="42" fill="#475569" />
        ` : isFlanged ? `
          <!-- Flanges nas extremidades -->
          <rect x="43" y="47" width="8" height="58" rx="1.5" fill="#64748b" stroke="#1e293b" stroke-width="1.4" />
          <rect x="269" y="47" width="8" height="58" rx="1.5" fill="#64748b" stroke="#1e293b" stroke-width="1.4" />
        ` : ''}

        <!-- Cota de diâmetro (esquerda) -->
        <line x1="28" y1="56" x2="46" y2="56" stroke="#64748b" stroke-width="1" />
        <line x1="28" y1="96" x2="46" y2="96" stroke="#64748b" stroke-width="1" />
        <line x1="33" y1="58" x2="33" y2="94" stroke="#0f172a" stroke-width="1.3" />
        <polygon points="33,56 30,63 36,63" fill="#0f172a" />
        <polygon points="33,96 30,89 36,89" fill="#0f172a" />
        <text x="16" y="79" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="11" font-weight="800" fill="#0f172a">Ø ${escHtml(diam)}</text>

        <!-- Etiqueta central TAG -->
        <rect x="112" y="64" width="96" height="24" rx="5" fill="#ffffff" fill-opacity="0.92" stroke="#1e293b" stroke-width="1.2" />
        <text x="160" y="79.5" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="12" font-weight="800" fill="#0f172a">TAG ${escHtml(baseTag)}</text>

        <!-- Rodapé técnico -->
        <text x="160" y="116" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="10.5" font-weight="700" fill="#334155">Tubo Reto · ${escHtml(extRaw)}${escHtml(qtyTxt)}</text>
        <text x="160" y="133" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="9.5" font-weight="600" fill="#64748b">Sem isométrico individual no PDF (consta na Tabela de Tubos Ranhurados)</text>
      </svg>
    `;
  }

  async function renderTagDrawingPreviewIntoBox(boxEl, info, { tag, isSup, token, hideOnMiss = true }) {
    if (!boxEl || !info || !info.page) {
      if (boxEl && hideOnMiss) boxEl.hidden = true;
      return false;
    }
    const cad = findCadernoDocForPreview(info.cadernoId, info.cadernoCode, isSup);
    if (!cad) {
      if (hideOnMiss) boxEl.hidden = true;
      return false;
    }
    const pageNum = parseInt(info.page, 10) || 1;
    const totalPages = info.numPages || cad.pages || '';
    const titleTxt = isSup ? '📐 Desenho do Suporte' : '📐 Desenho do Spool';
    boxEl.hidden = false;

    // Tubos retos listados na "Tabela de Tubos Ranhurados" não possuem página de desenho individual no PDF:
    // exibe desenho técnico esquemático com cotas reais (Ø, L, extremidades) + botão para abrir a tabela oficial do PDF.
    if (!isSup && info.source === 'table') {
      boxEl.innerHTML = `
        <div class="pv-drawing-head">
          <span class="pv-drawing-title">📐 Tubo Reto (Caderno)</span>
          <div class="pv-drawing-head-right">
            <span class="pv-drawing-meta">Tab. Pág. ${pageNum}${totalPages ? `/${totalPages}` : ''}</span>
            <button type="button" class="pv-drawing-zoom-btn" id="pvTagDrawingZoomBtn" title="Ver tabela oficial no PDF">📄 Ver Tabela</button>
          </div>
        </div>
        <div class="pv-drawing-frame pv-drawing-svg-wrap" id="pvTagDrawingFrameBtn" title="Clique para ver a tabela oficial no PDF">
          ${renderStraightPipeSvg(info, tag)}
        </div>
      `;
      const openTableLb = () => openTagDrawingLightbox({
        cad,
        pageNum,
        numPages: totalPages,
        tag,
        isSup: false,
        initialDataUrl: ''
      });
      const frameBtn = boxEl.querySelector('#pvTagDrawingFrameBtn');
      const zoomBtn = boxEl.querySelector('#pvTagDrawingZoomBtn');
      if (frameBtn) frameBtn.onclick = openTableLb;
      if (zoomBtn) zoomBtn.onclick = openTableLb;
      return true;
    }

    boxEl.innerHTML = `
      <div class="pv-drawing-head">
        <span class="pv-drawing-title">${titleTxt}</span>
        <span class="pv-drawing-meta">Pág. ${pageNum}${totalPages ? `/${totalPages}` : ''}</span>
      </div>
      <div class="pv-drawing-loading">⏳ Renderizando desenho do caderno…</div>
    `;

    try {
      const rendered = await renderCadernoPagePreviewDataUrl(cad, pageNum, 680);
      const card = $('pvTagCard');
      if (token !== tagPreviewRenderToken || pranchaSelectedTag !== tag || !card || card.hidden) return;
      if (!rendered?.dataUrl) {
        boxEl.hidden = true;
        return;
      }
      const numP = rendered.numPages || totalPages;
      boxEl.innerHTML = `
        <div class="pv-drawing-head">
          <span class="pv-drawing-title">${titleTxt}</span>
          <div class="pv-drawing-head-right">
            <span class="pv-drawing-meta">Pág. ${pageNum}${numP ? `/${numP}` : ''}</span>
            <button type="button" class="pv-drawing-zoom-btn" id="pvTagDrawingZoomBtn" title="Ampliar desenho">🔍 Ampliar</button>
          </div>
        </div>
        <button type="button" class="pv-drawing-frame" id="pvTagDrawingFrameBtn" title="Clique para ampliar o desenho">
          <img class="pv-drawing-img" src="${rendered.dataUrl}" alt="Desenho ${escHtml(tag)} (${escHtml(cad.code)} pág. ${pageNum})" />
        </button>
      `;
      const openLb = () => openTagDrawingLightbox({
        cad,
        pageNum,
        numPages: numP,
        tag,
        isSup,
        initialDataUrl: rendered.dataUrl
      });
      const frameBtn = boxEl.querySelector('#pvTagDrawingFrameBtn');
      const zoomBtn = boxEl.querySelector('#pvTagDrawingZoomBtn');
      if (frameBtn) frameBtn.onclick = openLb;
      if (zoomBtn) zoomBtn.onclick = openLb;
      return true;
    } catch (err) {
      console.warn('ProjetosVistas: falha ao renderizar miniatura do caderno:', err);
      if (token === tagPreviewRenderToken && boxEl && hideOnMiss) {
        boxEl.hidden = true;
      }
      return false;
    }
  }

  function getTagObservationText(tag, sp = null) {
    const rec = sp || findSpoolByTag(tag);
    if (rec && String(rec.pranchaObs || '').trim()) return String(rec.pranchaObs).trim();
    if (isValveTagCode(tag)) {
      const vm = findValveStatusRecord(tag);
      if (vm && String(vm.pranchaObs || '').trim()) return String(vm.pranchaObs).trim();
    }
    return '';
  }

  function isManualTagObservation(tag, sp = null) {
    return Boolean(getTagObservationText(tag, sp));
  }

  function saveTagObservation(tag, rawText, areaName = '') {
    const trimmed = String(rawText || '').trim();
    const now = new Date().toISOString();
    const isSup = isSupportMode();
    const isValve = !isSup && isValveTagCode(tag);

    if (isCopyMode()) {
      const copy = getActiveCopy();
      if (!copy) return;
      if (isValve) {
        const vKey = getValveMarkupKey(tag);
        if (!copy.markups) copy.markups = {};
        const prev = copy.markups[vKey] || {
          id: vKey,
          pranchaKey: getActivePranchaKey(),
          pageNum: pranchaPageNum,
          kind: 'valve-status',
          tag: String(tag).trim(),
          status: 'not-started'
        };
        prev.pranchaObs = trimmed;
        prev.updatedAt = now;
        copy.markups[vKey] = prev;
      } else {
        const key = getCopyTagKey(tag);
        if (!copy.tagStatuses) copy.tagStatuses = {};
        const prev = copy.tagStatuses[key] || {
          tag: String(tag).trim(),
          status: 'not-started'
        };
        prev.pranchaObs = trimmed;
        prev.updatedAt = now;
        copy.tagStatuses[key] = prev;
      }
      copy.updatedAt = now;
      saveCopiesLocal();
      renderPranchaHotspots();
      renderPranchaTagsPanel();
      renderCopyBanner();
      showTagInspectorCard(tag, areaName);
      if (typeof toast === 'function') toast(trimmed ? `💬 Observação da TAG ${tag} salva na cópia!` : `Observação da TAG ${tag} removida.`);
      return;
    }

    if (isValve) {
      const store = getActiveMarkupsStore();
      const vKey = getValveMarkupKey(tag);
      const curPrancha = getCurrentPranchaObj();
      const prev = findValveStatusRecord(tag) || store[vKey] || {
        id: vKey,
        pranchaKey: getActivePranchaKey(),
        pranchaCode: curPrancha?.code || '',
        pageNum: pranchaPageNum,
        kind: 'valve-status',
        tag: String(tag).trim(),
        status: 'not-started'
      };
      prev.pranchaObs = trimmed;
      prev.updatedAt = now;
      prev.deleted = false;
      store[prev.id || vKey] = prev;
      persistActiveMarkups();
      renderPranchaHotspots();
      renderPranchaTagsPanel();
      showTagInspectorCard(tag, areaName);
      if (typeof toast === 'function') toast(trimmed ? `💬 Observação da válvula ${tag} salva!` : `Observação da válvula ${tag} removida.`);
      return;
    }

    const sp = ensureSpoolForTag(tag, areaName || getCurrentPranchaObj()?.area || '');
    if (!sp) return;
    sp.pranchaObs = trimmed;
    sp.updatedAt = now;
    if (isSup) {
      if (typeof spoolSaveAuxiliary === 'function') spoolSaveAuxiliary();
    } else if (typeof spoolSaveAll === 'function' && typeof spoolDb !== 'undefined') {
      spoolSaveAll(spoolDb);
    }
    if (typeof renderSpools === 'function') renderSpools();
    renderPranchaHotspots();
    renderPranchaTagsPanel();
    showTagInspectorCard(tag, areaName);
    if (typeof toast === 'function') toast(trimmed ? `💬 Observação de ${tag} salva!` : `Observação de ${tag} removida.`);
  }

  function showTagInspectorCard(tag, areaName = '') {
    const card = $('pvTagCard');
    if (!card) return;
    const previewToken = ++tagPreviewRenderToken;
    const sp = findSpoolByTag(tag);
    const stKey = getVisualStatusKey(sp);
    const st = STATUS_META[stKey] || STATUS_META['not-started'];
    const dhCode = getActiveDhCode();
    const curPrancha = getActiveSheetList().find(p => p.id === activePranchaId);
    const caderno = findCadernoForTag(tag);
    const isSup = isSupportMode() || SUPPORT_TAG_FLEX_RE.test(String(tag || ''));
    SUPPORT_TAG_FLEX_RE.lastIndex = 0;
    const baseTagStr = stripTagInstanceSuffix(tag);
    const baseCode = isSup ? normalizeSupportCode(baseTagStr) : normalizeTag(baseTagStr);
    const sameTypeItems = isSup
      ? pranchaTags.filter(t => normalizeSupportCode(t.baseTag || stripTagInstanceSuffix(t.tag)) === baseCode)
      : pranchaTags.filter(t => normalizeTag(t.baseTag || stripTagInstanceSuffix(t.tag)) === baseCode);
    const sameTypeCount = sameTypeItems.length;
    const sameTypeInstalled = sameTypeItems.filter(t => {
      const rec = findSpoolByTag(t.tag);
      return rec && rec.status === 'installed';
    }).length;
    const cachedSupInfo = isSup ? getCachedSupportInfo(baseCode) : null;
    const cachedSpoolInfo = !isSup ? spoolInfoCache.get(baseCode) : null;
    const techHtml = isSup
      ? renderSupportTechHtml(cachedSupInfo, sp)
      : renderSpoolTechHtml(cachedSpoolInfo, sp);
    const hasSupportCadernos = isSup && getAllSupportCadernosPrioritized(curPrancha).length > 0;
    const allSpoolCads = !isSup ? getAllSpoolCadernosPrioritized(curPrancha, tag) : [];
    const hasSpoolCadernos = !isSup && allSpoolCads.length > 0;
    const targetPage = cachedSupInfo?.page || cachedSpoolInfo?.page || sp?.cadernoPage || null;
    const initialPreviewInfo = isSup
      ? (cachedSupInfo || (sp?.cadernoCode && sp?.cadernoPage ? { cadernoCode: sp.cadernoCode, page: sp.cadernoPage } : null))
      : (cachedSpoolInfo || (sp?.cadernoCode && sp?.cadernoPage ? { cadernoCode: sp.cadernoCode, page: sp.cadernoPage } : null));
    const canHaveDrawing = !isValveTagCode(tag) && Boolean(initialPreviewInfo?.page || hasSupportCadernos || hasSpoolCadernos);
    const len = !isSup && sp && typeof spoolLengthMeters === 'function' ? spoolLengthMeters(sp) : (sp?.lengthMeters || null);
    const sector = sp && typeof spoolSectorDisplayName === 'function'
      ? spoolSectorDisplayName(sp)
      : (sp?.sectorName || sp?.area || areaName || curPrancha?.area || '—');

    const activeChUnit = !isSup ? getActiveChillerUnit() : null;
    const displayTagHeading = activeChUnit ? `${tag} · ${activeChUnit.id}` : tag;
    const tagStock = (!isSup && !isValveTagCode(tag)) ? buildPranchaTagStockMap().get(baseCode) : null;
    const stockBoxHtml = (tagStock && tagStock.isRepeated) ? `
      <div class="pv-stock-box ${tagStock.inYard > 0 ? 'has-stock' : ''}">
        <div class="pv-stock-box-head">
          <strong>🟡 Estoque na Obra — TAG ${escHtml(baseTagStr)}</strong>
          <span class="pv-stock-ratio">${tagStock.receivedTotal}/${tagStock.total} recebidos</span>
        </div>
        <div class="pv-stock-box-meta">
          <span>🟡 Livres no pátio: <b>${tagStock.inYard}</b></span>
          <span>🟢 Instalados: <b>${tagStock.installed}</b></span>
          <span>⚪ Faltam chegar: <b>${tagStock.missing}</b></span>
        </div>
        ${tagStock.locations.length ? `<div class="pv-stock-box-loc">📍 Local de descarga: <b>${escHtml(tagStock.locations.join(', '))}</b></div>` : ''}
      </div>
    ` : '';

    card.innerHTML = `
      <div class="pv-card-head">
        <div>
          <span class="pv-st-badge" style="background:${st.bg};color:${st.css};border-color:${st.border};">${st.icon} ${st.label}</span>
          ${activeChUnit ? `<span class="pv-ch-card-badge">❄️ ${escHtml(activeChUnit.label)}</span>` : ''}
          <h3>${isSup ? '🔩 Suporte' : '🧵 Spool TAG'} ${escHtml(displayTagHeading)}</h3>
        </div>
        <button type="button" class="pv-card-x" id="pvTagCardClose" aria-label="Fechar">×</button>
      </div>
      ${stockBoxHtml}
      ${canHaveDrawing ? `
        <div id="pvTagDrawingBox" class="pv-drawing-box">
          <div class="pv-drawing-head">
            <span class="pv-drawing-title">${isSup ? '📐 Desenho do Suporte' : '📐 Desenho do Spool'}</span>
            ${targetPage ? `<span class="pv-drawing-meta">Pág. ${targetPage}</span>` : ''}
          </div>
          <div class="pv-drawing-loading">⏳ Carregando desenho do caderno…</div>
        </div>
      ` : ''}
      ${!isSup && (hasSpoolCadernos || techHtml) ? `
        <div id="pvSpoolTechInfo" class="pv-sup-tech-box">
          ${techHtml || `<div class="pv-sup-tech-loading">⏳ Lendo diâmetro, dimensão e conexões de ${escHtml(tag)} no caderno…</div>`}
        </div>
      ` : ''}
      <dl class="pv-card-dl">
        <dt>DH</dt><dd>${escHtml(dhCode)}</dd>
        ${activeChUnit ? `<dt>Chiller</dt><dd><b>${escHtml(activeChUnit.label)} (${escHtml(activeChUnit.id)})</b></dd>` : ''}
        ${isSup ? `<dt>Tipo no Caderno</dt><dd><b>${escHtml(baseCode)}</b> (${sameTypeCount} un. na prancha · ${sameTypeInstalled} inst.)</dd>` : (sameTypeCount > 1 ? `<dt>Mesmo N° na Prancha</dt><dd><b>${escHtml(baseTagStr)}</b> (${sameTypeCount} un. separadas · ${sameTypeInstalled} inst.)</dd>` : '')}
        ${isSup && sp?.supportType ? `<dt>Fixação Tipo</dt><dd>${sp.supportType === 'movable' ? '↔️ Móvel' : '🔒 Fixo'}</dd>` : ''}
        <dt>Área / Setor</dt><dd>${escHtml(sector)}</dd>
        ${!isSup && !cachedSpoolInfo && sp?.diameter ? `<dt>Diâmetro</dt><dd>${escHtml(sp.diameter)}</dd>` : ''}
        ${!cachedSpoolInfo && len ? `<dt>Comprimento</dt><dd>${Number(len).toFixed(2).replace('.', ',')} m</dd>` : ''}
        ${curPrancha ? `<dt>Prancha</dt><dd>${escHtml(curPrancha.code)}</dd>` : ''}
        ${sp?.statusDate ? `<dt>Atualizado</dt><dd>${escHtml(sp.statusDate)}${sp.statusBy ? ` · ${escHtml(sp.statusBy)}` : ''}</dd>` : ''}
        ${sp?.notes ? `<dt>Obs.</dt><dd>${escHtml(sp.notes)}</dd>` : ''}
      </dl>
      ${isSup ? `
        <div id="pvSupportTechInfo" class="pv-sup-tech-box">
          ${techHtml || (hasSupportCadernos ? `<div class="pv-sup-tech-loading">⏳ Lendo ficha técnica de ${escHtml(baseCode)} no caderno…</div>` : `<div class="pv-sup-tech-loading">Suba o caderno DF-SUP para ver a ficha técnica automática.</div>`)}
        </div>
      ` : ''}
      <div class="pv-st-grid">
        <button type="button" class="pv-st-btn ${stKey === 'installed-today' ? 'active-green' : ''}" data-pv-st="installed-today">🔵 Inst. Hoje</button>
        <button type="button" class="pv-st-btn ${stKey === 'installed' ? 'active-green' : ''}" data-pv-st="installed-prev">🟢 Instalado</button>
        <button type="button" class="pv-st-btn ${stKey === 'received-today' ? 'active-amber' : ''}" data-pv-st="received-today">🟠 Rec. Hoje</button>
        <button type="button" class="pv-st-btn ${stKey === 'received' ? 'active-amber' : ''}" data-pv-st="received">🟡 Recebido</button>
        <button type="button" class="pv-st-btn ${sp?.status === 'rejected' ? 'active-red' : ''}" data-pv-st="rejected">🔴 Reprovar</button>
        <button type="button" class="pv-st-btn ${sp?.status === 'returned' ? 'active-orange' : ''}" data-pv-st="returned">↩️ Devolver</button>
        <button type="button" class="pv-st-btn ${sp?.status === 'not-started' ? 'active-gray' : ''}" data-pv-st="not-started" style="grid-column:1/-1;">⚪ Pendente</button>
      </div>
      <div class="pv-obs-box">
        <label for="pvTagNotesInput">💬 Observação ${isCopyMode() ? '<span class="pv-obs-badge-copy">Cópia</span>' : ''}</label>
        <textarea id="pvTagNotesInput" rows="2" placeholder="Escreva uma observação para este ${isSup ? 'suporte' : (isValveTagCode(tag) ? 'item/válvula' : 'spool')}... (Ctrl+Enter salva)">${escHtml(getTagObservationText(tag, sp))}</textarea>
        <div class="pv-obs-actions">
          <button type="button" class="pv-btn small primary" id="pvTagNotesSaveBtn">💾 Salvar Obs.</button>
          ${getTagObservationText(tag, sp) ? `<button type="button" class="pv-btn small" id="pvTagNotesClearBtn" title="Limpar observação">✕ Limpar</button>` : ''}
        </div>
      </div>
      <div class="pv-card-actions">
        ${!isSup && !isValveTagCode(tag) ? `<button type="button" class="pv-btn" id="pvQuickReceiveTagBtn" style="background:#fef3c7;color:#92400e;border-color:#f59e0b;font-weight:800;">📥 Receber ${escHtml(baseTagStr)}</button>` : ''}
        ${(caderno || hasSupportCadernos || hasSpoolCadernos) ? `<button type="button" class="pv-btn primary" id="pvOpenCadernoForTag">📑 Abrir Ficha no Caderno${targetPage ? ` (Pág. ${targetPage})` : ''}</button>` : ''}
        ${sp ? `<button type="button" class="pv-btn" id="pvOpenSpoolModal">📝 Ficha / Obs</button>`
        : `<button type="button" class="pv-btn" id="pvRegisterTag">➕ Cadastrar no Controle</button>`}
      </div>
    `;
    const prevKey = card.dataset.activeKey || '';
    const nextKey = `tag:${tag}`;
    const shouldResetScroll = card.hidden || prevKey !== nextKey;
    card.dataset.activeKey = nextKey;
    card.hidden = false;
    if (shouldResetScroll) card.scrollTop = 0;

    const drawingBox = $('pvTagDrawingBox');
    let initialDrawingRendered = false;
    if (drawingBox && initialPreviewInfo?.page) {
      const willFallbackLookup = (isSup && !cachedSupInfo && hasSupportCadernos) || (!isSup && !cachedSpoolInfo && hasSpoolCadernos);
      renderTagDrawingPreviewIntoBox(drawingBox, initialPreviewInfo, {
        tag,
        isSup,
        token: previewToken,
        hideOnMiss: !willFallbackLookup
      }).then(ok => { initialDrawingRendered = Boolean(ok); });
    }

    if (isSup && !cachedSupInfo && hasSupportCadernos) {
      lookupSupportInfoInCadernos(baseCode, { silent: true }).then(info => {
        if (pranchaSelectedTag !== tag || card.hidden) return;
        const box = $('pvSupportTechInfo');
        const btn = $('pvOpenCadernoForTag');
        const dBox = $('pvTagDrawingBox');
        if (info) {
          if (box) box.innerHTML = renderSupportTechHtml(info, sp) || `<div class="pv-sup-tech-loading">Localizado em ${escHtml(info.cadernoCode)} · Pág. ${info.page}.</div>`;
          if (btn && info.page) {
            btn.textContent = `📑 Abrir Ficha no Caderno (Pág. ${info.page})`;
            btn.onclick = () => openCadernoAtTag(info.cadernoId, tag);
          }
          if (dBox && info.page) {
            renderTagDrawingPreviewIntoBox(dBox, info, { tag, isSup: true, token: previewToken, hideOnMiss: true });
          } else if (dBox && !initialDrawingRendered) {
            dBox.hidden = true;
          }
        } else {
          if (box && !techHtml) {
            box.innerHTML = `<div class="pv-sup-tech-loading">Ficha de ${escHtml(baseCode)} não encontrada nos cadernos carregados.</div>`;
          }
          if (dBox && !initialDrawingRendered) {
            const supCads = getAllSupportCadernosPrioritized(curPrancha);
            const cadNames = supCads.map(c => c.code).slice(0, 5).join(', ');
            dBox.hidden = false;
            dBox.innerHTML = `
              <div class="pv-drawing-head">
                <span class="pv-drawing-title">📐 Desenho do Suporte</span>
              </div>
              <div class="pv-drawing-loading" style="text-align:left;padding:8px 10px;line-height:1.4;">
                <b>${escHtml(baseCode)}</b> não consta nos ${supCads.length} caderno(s) de suportes carregado(s)${cadNames ? ` (${escHtml(cadNames)}${supCads.length > 5 ? '…' : ''})` : ''}.<br>
                <span style="font-weight:500;">Suba o caderno <b>DF-SUP</b> correspondente em <b>📤 Subir PDF</b> para exibir o desenho aqui.</span>
              </div>
            `;
          }
        }
      }).catch(() => {
        const dBox = $('pvTagDrawingBox');
        if (dBox && !initialDrawingRendered) dBox.hidden = true;
      });
    }

    if (!isSup && !cachedSpoolInfo && hasSpoolCadernos) {
      lookupSpoolInfoInCadernos(tag).then(info => {
        if (pranchaSelectedTag !== tag || card.hidden) return;
        const box = $('pvSpoolTechInfo');
        const btn = $('pvOpenCadernoForTag');
        const dBox = $('pvTagDrawingBox');
        if (info) {
          if (sp) {
            let changed = false;
            if (!sp.diameter && info.diameter) { sp.diameter = info.diameter; changed = true; }
            if (!sp.lengthMeters && info.lengthMeters) { sp.lengthMeters = info.lengthMeters; changed = true; }
            if (changed && !isCopyMode() && typeof spoolSaveAll === 'function' && typeof spoolDb !== 'undefined') {
              spoolSaveAll(spoolDb);
            }
          }
          if (box) box.innerHTML = renderSpoolTechHtml(info, sp) || `<div class="pv-sup-tech-loading">Localizado em ${escHtml(info.cadernoCode)} · Pág. ${info.page}.</div>`;
          if (btn && info.page) {
            btn.textContent = `📑 Abrir Ficha no Caderno (Pág. ${info.page})`;
            btn.onclick = () => openCadernoAtTag(info.cadernoId, tag);
          }
          if (dBox && info.page) {
            renderTagDrawingPreviewIntoBox(dBox, info, { tag, isSup: false, token: previewToken });
          } else if (dBox && !initialPreviewInfo?.page) {
            dBox.hidden = true;
          }
        } else {
          if (box && !techHtml) {
            const cadNames = allSpoolCads.map(c => c.code).slice(0, 8).join(', ');
            box.innerHTML = `<div class="pv-sup-tech-loading">TAG ${escHtml(tag)} não encontrada nos ${allSpoolCads.length} caderno(s) carregado(s).<br><span style="font-weight:500;opacity:.85;">Verificados: ${escHtml(cadNames)}${allSpoolCads.length > 8 ? '…' : ''}.</span><br>Suba o caderno desta revisão em <b>Subir PDF</b>.</div>`;
          }
          if (dBox && !initialPreviewInfo?.page) dBox.hidden = true;
        }
      }).catch(() => {
        const dBox = $('pvTagDrawingBox');
        if (dBox && !initialPreviewInfo?.page) dBox.hidden = true;
      });
    }

    $('pvTagCardClose').onclick = () => {
      card.hidden = true;
      pranchaSelectedTag = null;
      renderPranchaHotspots();
    };
    const notesInput = $('pvTagNotesInput');
    const notesSaveBtn = $('pvTagNotesSaveBtn');
    const notesClearBtn = $('pvTagNotesClearBtn');
    if (notesSaveBtn && notesInput) {
      notesSaveBtn.onclick = () => saveTagObservation(tag, notesInput.value, areaName);
      notesInput.onkeydown = ev => {
        if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
          ev.preventDefault();
          saveTagObservation(tag, notesInput.value, areaName);
        }
      };
    }
    if (notesClearBtn) {
      notesClearBtn.onclick = () => saveTagObservation(tag, '', areaName);
    }
    card.querySelectorAll('[data-pv-st]').forEach(btn => {
      btn.onclick = () => {
        applyStatusToTag(tag, btn.dataset.pvSt, areaName || curPrancha?.area || '');
        showTagInspectorCard(tag, areaName);
      };
    });
    const quickRecBtn = $('pvQuickReceiveTagBtn');
    if (quickRecBtn) {
      if (isCopyMode()) {
        quickRecBtn.hidden = true;
      } else {
        quickRecBtn.onclick = () => {
          if (typeof spoolOpenQuickReceiveModal === 'function') {
            spoolOpenQuickReceiveModal(baseTagStr);
          }
        };
      }
    }
    const openCadBtn = $('pvOpenCadernoForTag');
    if (openCadBtn && (caderno || hasSupportCadernos || hasSpoolCadernos)) {
      openCadBtn.onclick = () => openCadernoAtTag(cachedSupInfo?.cadernoId || cachedSpoolInfo?.cadernoId || caderno?.id || null, tag);
    }
    const openModalBtn = $('pvOpenSpoolModal');
    if (openModalBtn && sp) {
      openModalBtn.onclick = () => {
        if (isCopyMode()) {
          const copy = getActiveCopy();
          const key = getCopyTagKey(tag);
          const curNotes = sp.notes || '';
          const newNotes = prompt(`Observação na CÓPIA para TAG ${tag}:`, curNotes);
          if (newNotes === null) return;
          if (copy) {
            if (!copy.tagStatuses) copy.tagStatuses = {};
            if (!copy.tagStatuses[key]) {
              copy.tagStatuses[key] = { tag: String(tag).trim(), status: sp.status || 'not-started', updatedAt: new Date().toISOString() };
            }
            copy.tagStatuses[key].notes = newNotes.trim();
            copy.tagStatuses[key].updatedAt = new Date().toISOString();
            copy.updatedAt = new Date().toISOString();
            saveCopiesLocal();
          }
          showTagInspectorCard(tag, areaName);
          if (typeof toast === 'function') toast(`Observação da TAG ${tag} salva na cópia!`);
          return;
        }
        if (isSup) {
          const curNotes = sp.notes || '';
          const newNotes = prompt(`Observação / Ficha do Suporte ${tag} (${dhCode}):`, curNotes);
          if (newNotes === null) return;
          sp.notes = newNotes.trim();
          sp.updatedAt = new Date().toISOString();
          if (typeof spoolSaveAuxiliary === 'function') spoolSaveAuxiliary();
          if (typeof renderSpools === 'function') renderSpools();
          showTagInspectorCard(tag, areaName);
          if (typeof toast === 'function') toast(`Ficha do suporte ${tag} atualizada!`);
          return;
        }
        if (typeof spoolOpenQuickActionModal === 'function') spoolOpenQuickActionModal(sp.id);
      };
    }
    const regBtn = $('pvRegisterTag');
    if (regBtn) {
      regBtn.onclick = () => {
        ensureSpoolForTag(tag, areaName || curPrancha?.area || '');
        refreshSpoolVisuals();
        showTagInspectorCard(tag, areaName);
        setStatusMsg(`TAG ${tag} cadastrada no Controle de Spools (${dhCode}).`);
      };
    }
  }

  /* ================= Pan, Zoom e Salto para Vistas / Cortes ================= */
  const PRANCHA_MIN_ZOOM = 0.08;
  const PRANCHA_MAX_ZOOM = 24;

  function applyPranchaTransform(opts = {}) {
    const stage = $('pvStage');
    if (!stage) return;
    const interactive = Boolean(opts && opts.interactive);
    const tf = `translate3d(${pranchaPanX}px, ${pranchaPanY}px, 0) scale(${pranchaZoom})`;
    stage.style.transform = tf;
    // Só recalcula --pv-inv-scale quando o zoom muda (evita style recalc em centenas de hotspots durante pan!)
    const invScaleStr = Math.max(0.22, Math.min(1.15, 0.72 / Math.max(pranchaZoom, 0.55))).toFixed(3);
    const hw = $('pvHotspotsWrap');
    if (hw) hw.style.transform = tf;
    if (invScaleStr !== lastAppliedInvScale) {
      lastAppliedInvScale = invScaleStr;
      stage.style.setProperty('--pv-inv-scale', invScaleStr);
      if (hw) hw.style.setProperty('--pv-inv-scale', invScaleStr);
    }
    const zText = Math.round(pranchaZoom * 100) + '%';
    if (zText !== lastAppliedZoomText) {
      lastAppliedZoomText = zText;
      const zLbl = $('pvZoomLbl');
      if (zLbl) zLbl.textContent = zText;
      const zTouchLbl = $('pvTouchZoomLbl');
      if (zTouchLbl) zTouchLbl.textContent = zText;
    }
    if (isCurrentPranchaTypical() && activePranchaId && pranchaBaseW > 0 && pranchaBaseH > 0) {
      typicalChillerViewportState = {
        pranchaId: activePranchaId,
        zoom: pranchaZoom,
        panX: pranchaPanX,
        panY: pranchaPanY
      };
    }
    if (pranchaSelectedMarkupId) {
      updateMarkupPopoverPosition();
    }
    if (interactive) {
      clearHiResOverlay();
    } else {
      scheduleHiResViewportRender();
    }
  }

  function scheduleInteractivePranchaTransform() {
    if (pranchaTransformRaf) return;
    pranchaTransformRaf = requestAnimationFrame(() => {
      pranchaTransformRaf = 0;
      applyPranchaTransform({ interactive: true });
    });
  }

  function zoomPranchaAt(targetZoom, anchorX = null, anchorY = null) {
    const vp = $('pvViewport');
    if (!vp) return;
    const vw = Math.max(vp.clientWidth, 100);
    const vh = Math.max(vp.clientHeight, 100);
    const ax = anchorX === null ? vw / 2 : anchorX;
    const ay = anchorY === null ? vh / 2 : anchorY;
    const newZoom = Math.max(PRANCHA_MIN_ZOOM, Math.min(PRANCHA_MAX_ZOOM, targetZoom));
    const scaleRatio = newZoom / Math.max(pranchaZoom, 0.0001);
    pranchaPanX = ax - (ax - pranchaPanX) * scaleRatio;
    pranchaPanY = ay - (ay - pranchaPanY) * scaleRatio;
    pranchaZoom = newZoom;
    applyPranchaTransform();
  }

  function fitPranchaToViewport() {
    const vp = $('pvViewport');
    if (!vp || !pranchaBaseW || !pranchaBaseH) return;
    const vw = Math.max(vp.clientWidth, 200);
    const vh = Math.max(vp.clientHeight, 200);
    const z = Math.min((vw - 24) / pranchaBaseW, (vh - 24) / pranchaBaseH);
    pranchaZoom = Math.max(0.12, Math.min(3, z));
    pranchaPanX = (vw - pranchaBaseW * pranchaZoom) / 2;
    pranchaPanY = (vh - pranchaBaseH * pranchaZoom) / 2;
    applyPranchaTransform();
  }

  function zoomToRegionPct(xPct, yPct, wPct, hPct) {
    const vp = $('pvViewport');
    if (!vp || !pranchaBaseW || !pranchaBaseH) return;
    const vw = Math.max(vp.clientWidth, 200);
    const vh = Math.max(vp.clientHeight, 200);
    const regW = Math.max(0.04, wPct) * pranchaBaseW;
    const regH = Math.max(0.04, hPct) * pranchaBaseH;
    const z = Math.min((vw - 28) / regW, (vh - 28) / regH);
    pranchaZoom = Math.max(0.18, Math.min(14, z));
    const cx = (xPct + wPct / 2) * pranchaBaseW;
    const cy = (yPct + hPct / 2) * pranchaBaseH;
    pranchaPanX = vw / 2 - cx * pranchaZoom;
    pranchaPanY = vh / 2 - cy * pranchaZoom;
    applyPranchaTransform();
  }

  function jumpToVista(vista) {
    if (!vista) return;
    pranchaActiveVistaId = vista.id;
    document.querySelectorAll('[data-pv-vista]').forEach(b => b.classList.toggle('on', b.dataset.pvVista === vista.id));
    if (vista.id === 'geral' || !vista.box) {
      fitPranchaToViewport();
      setStatusMsg('Prancha completa enquadrada.');
      return;
    }
    // Usa as coordenadas calibradas da vista diretamente (evita saltos errados para textos do carimbo ou planta geral)
    if (Array.isArray(vista.box) && vista.box.length === 4) {
      const [bx, by, bw, bh] = vista.box;
      zoomToRegionPct(bx, by, bw, bh);
      setStatusMsg(`Vista focada: ${vista.label}.`);
      return;
    }
    // Fallback por busca textual apenas se a vista não tiver box definido
    if (vista.search && pranchaTextItems.length) {
      const needle = vista.search.toUpperCase();
      const found = pranchaTextItems.find(it => it.str.includes(needle));
      if (found) {
        const bw = 0.32;
        const bh = 0.32;
        const bx = Math.max(0, Math.min(1 - bw, found.xPct - bw * 0.45));
        const by = Math.max(0, Math.min(1 - bh, found.yPct - bh * 0.45));
        zoomToRegionPct(bx, by, bw, bh);
        setStatusMsg(`Vista focada: ${vista.label}.`);
        return;
      }
    }
    fitPranchaToViewport();
  }

  function focusTagOnPrancha(tag) {
    const norm = normalizeTag(tag);
    const found = pranchaTags.find(t => normalizeTag(t.tag) === norm)
      || pranchaTags.find(t => normalizeTag(t.baseTag || stripTagInstanceSuffix(t.tag)) === norm);
    if (!found) {
      setStatusMsg(`TAG ${tag} não encontrada nesta prancha.`);
      return;
    }
    pranchaSelectedTag = found.tag;
    zoomToRegionPct(Math.max(0, found.xPct - 0.055), Math.max(0, found.yPct - 0.055), 0.11, 0.11);
    renderPranchaHotspots();
    renderPranchaTagsPanel();
    const curPrancha = getPranchasList().find(p => p.id === activePranchaId);
    showTagInspectorCard(found.tag, curPrancha ? `${curPrancha.pavimento} · ${curPrancha.area}` : '');
  }

  /* ================= Detector Automático de Tubo de Spool (entre válvulas/flanges/tês) ================= */
  let cachedCanvasPixels = null; // { pranchaKey, w, h, data }

  function getPranchaCanvasPixels() {
    const key = getActivePranchaKey();
    if (cachedCanvasPixels && cachedCanvasPixels.pranchaKey === key) return cachedCanvasPixels;
    const canvas = $('pvCanvas');
    if (!canvas || !canvas.width || !canvas.height) return null;
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      cachedCanvasPixels = { pranchaKey: key, w: canvas.width, h: canvas.height, data: imgData.data };
      return cachedCanvasPixels;
    } catch (_) {
      return null;
    }
  }

  function classifyPipePixel(data, w, h, x, y) {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return 'empty';
    const idx = (iy * w + ix) * 4;
    const r = data[idx], g = data[idx + 1], b = data[idx + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx - mn;
    // Preto / cinza escuro = linha de acoplamento, flange, borda de tubo ou linha de chamada
    if (mx < 95) return 'dark';
    // Branco / cinza claro = fundo
    if (sat < 38) return 'empty';
    // Amarelo / dourado = válvula no desenho!
    if (r > 180 && g > 150 && b < 110) return 'valve';
    // Azul/Violeta (AAG), Magenta/Rosa (RAG), Vermelho (cavalete) = interior do tubo!
    if (b > 130 && b > g + 25) return 'pipe-blue';
    if (r > 160 && b > 120 && g < 110) return 'pipe-magenta';
    if (r > 180 && g < 90 && b < 90) return 'pipe-red';
    return 'pipe-other';
  }

  function isPipeColor(cls) {
    return cls === 'pipe-blue' || cls === 'pipe-magenta' || cls === 'pipe-red' || cls === 'pipe-other';
  }

  function measurePipeAtPoint(px, py) {
    const buf = getPranchaCanvasPixels();
    if (!buf) return null;
    const { w, h, data } = buf;

    const sampleAt = (sx, sy) => {
      const baseCls = classifyPipePixel(data, w, h, sx, sy);
      if (!isPipeColor(baseCls)) return null;
      const walkAxis = (dx, dy) => {
        let steps = 0;
        while (steps < 28) {
          const c1 = classifyPipePixel(data, w, h, sx + dx * (steps + 1), sy + dy * (steps + 1));
          if (c1 === baseCls) { steps++; continue; }
          // Atravessa linha de centro tracejada interna do tubo (1-2 px escura/cinza com mesma cor logo depois)
          if (c1 === 'dark' || c1 === 'empty') {
            const c2 = classifyPipePixel(data, w, h, sx + dx * (steps + 2), sy + dy * (steps + 2));
            if (c2 === baseCls) { steps += 2; continue; }
            const c3 = classifyPipePixel(data, w, h, sx + dx * (steps + 3), sy + dy * (steps + 3));
            if ((c2 === 'dark' || c2 === 'empty') && c3 === baseCls) { steps += 3; continue; }
          }
          break;
        }
        return steps;
      };
      const up = walkAxis(0, -1);
      const down = walkAxis(0, 1);
      const left = walkAxis(-1, 0);
      const right = walkAxis(1, 0);
      const vSpan = up + down + 1;
      const hSpan = left + right + 1;
      const isHoriz = hSpan >= vSpan;
      const thickness = Math.max(1.4, Math.min(8.5, (isHoriz ? vSpan : hSpan)));
      const cx = isHoriz ? (sx + 0.5) : (sx + (right - left) / 2 + 0.5);
      const cy = isHoriz ? (sy + (down - up) / 2 + 0.5) : (sy + 0.5);
      return {
        isHoriz,
        thickness,
        cx,
        cy,
        baseCls,
        halfSpan: Math.max(1, Math.floor((isHoriz ? vSpan : hSpan) / 2)),
        majorSpan: Math.max(hSpan, vSpan),
        minorSpan: Math.min(hSpan, vSpan)
      };
    };

    // Testa pequenos desvios para escapar da linha de chamada da TAG E de derivações/tês logo ao lado!
    // Entre amostras longas (majorSpan >= 8), prefere a de MENOR minorSpan (espessura real do tubo, sem inflar em tês!)
    const offsets = [[0, 0], [3, 0], [-3, 0], [6, 0], [-6, 0], [0, 3], [0, -3], [0, 6], [0, -6]];
    let best = null;
    for (const [ox, oy] of offsets) {
      const res = sampleAt(px + ox, py + oy);
      if (!res) continue;
      if (!best) { best = res; continue; }
      const resLong = res.majorSpan >= 8;
      const bestLong = best.majorSpan >= 8;
      if (resLong && !bestLong) { best = res; continue; }
      if (resLong && bestLong) {
        if (res.minorSpan < best.minorSpan || (res.minorSpan === best.minorSpan && res.majorSpan > best.majorSpan)) {
          best = res;
        }
      } else if (!bestLong && res.majorSpan > best.majorSpan) {
        best = res;
      }
    }
    return best;
  }

  function traceSpoolBoundsFromPoint(px, py, sourceTagObj = null) {
    const buf = getPranchaCanvasPixels();
    if (!buf) return null;
    const info = measurePipeAtPoint(px, py);
    if (!info) return null;
    const { w, h, data } = buf;
    const { isHoriz, thickness, cx, cy, baseCls, halfSpan } = info;
    const maxWalk = Math.round(Math.max(w, h) * 0.16); // limite de segurança por spool

    const isJointAt = (posAlong) => {
      let darkCount = 0, pipeCount = 0, valveCount = 0;
      const sampleR = Math.max(1, halfSpan);
      for (let off = -sampleR; off <= sampleR; off++) {
        const sx = isHoriz ? posAlong : (cx + off);
        const sy = isHoriz ? (cy + off) : posAlong;
        const c = classifyPipePixel(data, w, h, sx, sy);
        if (c === baseCls) pipeCount++;
        else if (c === 'dark') darkCount++;
        else if (c === 'valve') valveCount++;
      }
      // Válvula amarela ou linha escura atravessando o tubo (acoplamento/flange/tê) ou fim do tubo
      if (valveCount > 0) return true;
      if (pipeCount === 0) return true;
      if (darkCount >= Math.max(2, sampleR)) return true;
      // Verifica "orelha" do acoplamento ranhurado / flange logo fora da borda do tubo (+2..+4 px)
      const outer1 = classifyPipePixel(data, w, h, isHoriz ? posAlong : cx + sampleR + 3, isHoriz ? cy + sampleR + 3 : posAlong);
      const outer2 = classifyPipePixel(data, w, h, isHoriz ? posAlong : cx - sampleR - 3, isHoriz ? cy - sampleR - 3 : posAlong);
      if ((outer1 === 'dark' || outer1 === 'valve') && (outer2 === 'dark' || outer2 === 'valve') && darkCount >= 1) return true;
      return false;
    };

    const startPos = isHoriz ? Math.round(cx) : Math.round(cy);
    const sampleR = Math.max(1, halfSpan);

    // Encontra a borda externa exata do tubo (atravessa linha de centro e inclui o contorno preto de 1-2 px, inclusive tubos 12"-16")
    const findPipeOuterEdge = (sign) => {
      let edge = 0;
      for (let off = 1; off <= 16; off++) {
        const sx = Math.round(isHoriz ? startPos : (cx + sign * off));
        const sy = Math.round(isHoriz ? (cy + sign * off) : startPos);
        const c = classifyPipePixel(data, w, h, sx, sy);
        if (c === baseCls || c === 'dark') {
          edge = off;
          continue;
        }
        // Se for 1 px cinza claro da linha de centro interna e o tubo continuar logo após, continua!
        const sx2 = Math.round(isHoriz ? startPos : (cx + sign * (off + 1)));
        const sy2 = Math.round(isHoriz ? (cy + sign * (off + 1)) : startPos);
        if (classifyPipePixel(data, w, h, sx2, sy2) === baseCls) {
          edge = off + 1;
          continue;
        }
        break;
      }
      return Math.max(sampleR, edge);
    };
    const edgePos = findPipeOuterEdge(1);
    const edgeNeg = findPipeOuterEdge(-1);
    const trueThickness = Math.max(1.4, Math.min(14, (edgePos + edgeNeg) - 1));
    const trueCenterCross = (isHoriz ? cy : cx) + (edgePos - edgeNeg) / 2;

    const isNonWhite = (x, y) => {
      const ix = Math.round(x), iy = Math.round(y);
      if (ix < 0 || iy < 0 || ix >= w || iy >= h) return false;
      const idx = (iy * w + ix) * 4;
      return Math.min(data[idx], data[idx + 1], data[idx + 2]) < 242;
    };

    const isEarPixel = (posAlong, off) => {
      const sx = Math.round(isHoriz ? posAlong : (cx + off));
      const sy = Math.round(isHoriz ? (cy + off) : posAlong);
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) return '';
      const cls = classifyPipePixel(data, w, h, sx, sy);
      if (cls === baseCls) return 'pipe';
      const idx = (sy * w + sx) * 4;
      const mx = Math.max(data[idx], data[idx + 1], data[idx + 2]);
      // Orelha de acoplamento/flange (inclui anti-aliasing suave < 222; linhas de eixo são descartadas pelo farBusy em 4..6 px!)
      if (mx < 222) return 'dark';
      return '';
    };

    const getDarknessAt = (posAlong, off) => {
      const sx = Math.round(isHoriz ? posAlong : (cx + off));
      const sy = Math.round(isHoriz ? (cy + off) : posAlong);
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) return 0;
      const idx = (sy * w + sx) * 4;
      return 255 - Math.min(data[idx], data[idx + 1], data[idx + 2]);
    };

    const getPxClass = (posAlong, off) => {
      const sx = isHoriz ? posAlong : (cx + off);
      const sy = isHoriz ? (cy + off) : posAlong;
      return classifyPipePixel(data, w, h, sx, sy);
    };

    const checkNonWhite = (posAlong, off) => {
      const sx = isHoriz ? posAlong : (cx + off);
      const sy = isHoriz ? (cy + off) : posAlong;
      return isNonWhite(sx, sy);
    };

    // Classifica o que existe na seção transversal posAlong:
    // 'pipe' | 'valve' | 'end' | 'coupling' | 'tee' | 'thin' | 'solid-dark'
    const inspectSlice = (posAlong) => {
      let darkCount = 0, pipeCount = 0, valveCount = 0;
      for (let off = -sampleR; off <= sampleR; off++) {
        const c = getPxClass(posAlong, off);
        if (c === baseCls) pipeCount++;
        else if (c === 'dark') darkCount++;
        else if (c === 'valve') valveCount++;
      }
      // 1) Válvula amarela PRINCIPAL no tubo (atravessa toda a bitola do tubo; ignora purgador/vent pequeno no meio de tubos grandes!)
      const isFullValve = (valveCount >= Math.max(2, Math.round(sampleR * 1.1))) || (valveCount > 0 && pipeCount <= 1);
      if (isFullValve) return 'valve';
      if (valveCount > 0 && (getPxClass(posAlong, edgePos + 1) === 'valve' || getPxClass(posAlong, -(edgeNeg + 1)) === 'valve')) {
        return 'valve';
      }

      // 2) Fim do tubo / curva (sem cor do tubo nem contorno escuro)
      if (pipeCount === 0 && darkCount === 0) return 'end';

      // 3) Derivação (tê mecânico): tubo da mesma cor saindo perpendicularmente (+5..+10 px fora da borda) -> ATRAVESSAR!
      let teeOut = false;
      for (let e = 5; e <= 10; e++) {
        if (getPxClass(posAlong, edgePos + e) === baseCls || getPxClass(posAlong, -(edgeNeg + e)) === baseCls) {
          teeOut = true;
          break;
        }
      }
      if (teeOut) return 'tee';

      // 4) Acoplamento ranhurado / flange:
      //    - Pico LOCAL simétrico fora da borda nos dois lados (mais escuro que o tubo reto ±4 px ao lado, evitando falso positivo de anti-aliasing da borda!)
      //    - Fundo BRANCO logo após a orelha em +(edgePos+4..6) e -(edgeNeg+4..6) -> descarta linhas de eixo!
      const earDarkPos = Math.max(getDarknessAt(posAlong, edgePos + 1), getDarknessAt(posAlong, edgePos + 2));
      const earDarkNeg = Math.max(getDarknessAt(posAlong, -(edgeNeg + 1)), getDarknessAt(posAlong, -(edgeNeg + 2)));
      const basePos = Math.min(
        Math.max(getDarknessAt(posAlong - 4, edgePos + 1), getDarknessAt(posAlong - 4, edgePos + 2)),
        Math.max(getDarknessAt(posAlong + 4, edgePos + 1), getDarknessAt(posAlong + 4, edgePos + 2))
      );
      const baseNeg = Math.min(
        Math.max(getDarknessAt(posAlong - 4, -(edgeNeg + 1)), getDarknessAt(posAlong - 4, -(edgeNeg + 2))),
        Math.max(getDarknessAt(posAlong + 4, -(edgeNeg + 1)), getDarknessAt(posAlong + 4, -(edgeNeg + 2)))
      );
      const earPos = (earDarkPos - basePos) >= 35;
      const earNeg = (earDarkNeg - baseNeg) >= 35;
      if (earPos && earNeg) {
        let farPosBusy = false, farNegBusy = false;
        for (let e = 4; e <= 6; e++) {
          if (checkNonWhite(posAlong, edgePos + e)) farPosBusy = true;
          if (checkNonWhite(posAlong, -(edgeNeg + e))) farNegBusy = true;
        }
        if (!farPosBusy && !farNegBusy) {
          return 'coupling';
        }
        // Continua riscado em 4..6 px -> linha de eixo cinza/escura passando por cima do tubo -> ATRAVESSAR!
        return pipeCount > 0 ? 'pipe' : 'thin';
      }

      // 5) Obstáculo sólido sem cor do tubo vs linha fina sobre o tubo
      if (pipeCount === 0) return 'solid-dark';
      return 'pipe';
    };

    let crossedTee = false;
    const walkDir = (dir) => {
      let limit = startPos;
      let emptyRun = 0;
      let darkRun = 0;
      for (let step = 1; step <= maxWalk; step++) {
        const p = startPos + dir * step;
        const kind = inspectSlice(p);
        if (kind === 'valve') break;
        if (kind === 'end') {
          emptyRun++;
          if (emptyRun >= 3) break;
          continue;
        }
        emptyRun = 0;
        if (kind === 'tee') {
          // Atravessa derivação / tê mecânico (o spool continua de válvula a válvula ou válvula a acoplamento!)
          crossedTee = true;
          darkRun = 0;
          limit = p;
          continue;
        }
        if (kind === 'coupling') {
          // O TAG do spool fica sempre no meio: ignora os primeiros 10 px (linha de chamada do próprio TAG!)
          if (step <= 10) { limit = p; continue; }
          // Verifica se logo antes ou logo depois (-10..+10 px) há derivação (tê mecânico) -> se houver, atravessa!
          let isTeeNear = false;
          for (let look = -10; look <= 10; look++) {
            if (look === 0) continue;
            if (inspectSlice(p + look) === 'tee') { isTeeNear = true; break; }
          }
          if (isTeeNear) { crossedTee = true; limit = p; continue; }
          // Acoplamento ranhurado / flange real de emenda de spool -> PARA AQUI!
          break;
        }
        if (kind === 'solid-dark' || kind === 'thin') {
          // Só interrompe se o tubo realmente sumiu por >= 5 px seguidos
          darkRun++;
          if (darkRun >= 5) break;
          limit = p;
          continue;
        }
        darkRun = 0;
        limit = p;
      }
      return limit;
    };

    let pMin = walkDir(-1);
    let pMax = walkDir(1);

    // Garantia adicional: um spool NUNCA pode invadir outra TAG alinhada na MESMA linha/tubo!
    // Só divide quando existe de fato um acoplamento/válvula real (score >= 24) entre as duas TAGs da mesma fileira.
    const clampAgainstNeighborTags = (curMin, curMax) => {
      const pipeCrossPos = isHoriz ? cy : cx;
      const srcCross = sourceTagObj ? Math.round((isHoriz ? sourceTagObj.yPct * h : sourceTagObj.xPct * w)) : null;
      const maxCrossDist = Math.round(Math.max(w, h) * 0.045);
      const findBestJointBetween = (a, b) => {
        const lo = Math.min(a, b) + 4;
        const hi = Math.max(a, b) - 4;
        if (hi <= lo) return null;
        let bestP = null, bestScore = 0;
        for (let p = lo; p <= hi; p++) {
          let score = 0;
          const k = inspectSlice(p);
          if (k === 'valve') score += 200;
          else if (k === 'coupling') score += 140;
          // Pontua orelhas externas (mesmo anti-aliased)
          const dPos = Math.max(getDarknessAt(p, edgePos + 1), getDarknessAt(p, edgePos + 2));
          const dNeg = Math.max(getDarknessAt(p, -(edgeNeg + 1)), getDarknessAt(p, -(edgeNeg + 2)));
          if (dPos >= 18 && dNeg >= 18) score += Math.min(dPos, dNeg);
          // Pontua costura vertical INTERNA de acoplamento rente à borda do tubo (como no corte do 2003!)
          let innerDarkSum = 0, innerCnt = 0;
          for (let off = -sampleR; off <= sampleR; off++) {
            innerDarkSum += getDarknessAt(p, off);
            innerCnt++;
          }
          const avgInnerDark = innerCnt ? innerDarkSum / innerCnt : 0;
          const isGrid = checkNonWhite(p, edgePos + 5) && checkNonWhite(p, -(edgeNeg + 5));
          if (!isGrid && avgInnerDark >= 28) score += avgInnerDark * 1.4;
          // Descarta linhas de eixo (que continuam riscadas em 5 px fora do tubo)
          if (isGrid) score -= 140;
          if (score > bestScore) { bestScore = score; bestP = p; }
        }
        return bestScore >= 32 ? bestP : null;
      };

      for (const other of pranchaTags) {
        const ox = Math.round(other.xPct * w);
        const oy = Math.round(other.yPct * h);
        const otherAlong = isHoriz ? ox : oy;
        const otherCross = isHoriz ? oy : ox;
        if (Math.abs(otherAlong - startPos) < 12) continue;
        if (Math.abs(otherCross - pipeCrossPos) > maxCrossDist) continue;
        // Ignora TAGs de outros tubos/ramais que estejam em outra fileira (ex.: TAG de dreno 2" abaixo do tronco)
        if (srcCross !== null && Math.abs(otherCross - srcCross) > 22) continue;
        if (otherAlong > startPos && otherAlong < curMax) {
          const splitP = findBestJointBetween(startPos, otherAlong);
          if (splitP !== null) curMax = splitP;
        } else if (otherAlong < startPos && otherAlong > curMin) {
          const splitP = findBestJointBetween(otherAlong, startPos);
          if (splitP !== null) curMin = splitP;
        }
      }
      return [curMin, curMax];
    };
    [pMin, pMax] = clampAgainstNeighborTags(pMin, pMax);

    if (pMax - pMin < 6) return null;
    if (isHoriz) {
      return {
        points: [[pMin / w, trueCenterCross / h], [pMax / w, trueCenterCross / h]],
        thickness: trueThickness,
        hasTee: crossedTee
      };
    }
    return {
      points: [[trueCenterCross / w, pMin / h], [trueCenterCross / w, pMax / h]],
      thickness: trueThickness,
      hasTee: crossedTee
    };
  }

  function traceTagPipeGeometry(tagObj) {
    const buf = getPranchaCanvasPixels();
    if (!buf || !tagObj) return null;
    const { w, h, data } = buf;
    const tx = Math.round(tagObj.xPct * w);
    const ty = Math.round(tagObj.yPct * h);
    const boxHalfW = Math.max(8, Math.round((tagObj.wPct || 0.012) * w * 0.55));
    const boxHalfH = Math.max(6, Math.round((tagObj.hPct || 0.009) * h * 0.6));
    const maxSearch = Math.round(Math.max(w, h) * 0.075);

    const isDarkLinePx = (x, y) => {
      const ix = Math.round(x), iy = Math.round(y);
      if (ix < 0 || iy < 0 || ix >= w || iy >= h) return false;
      const idx = (iy * w + ix) * 4;
      const mx = Math.max(data[idx], data[idx + 1], data[idx + 2]);
      const sat = mx - Math.min(data[idx], data[idx + 1], data[idx + 2]);
      return mx < 165 && sat < 40;
    };

    // 1) Detecta em qual direção sai a linha preta de chamada da TAG (4 cardeais + 4 diagonais, como 1212 e 1250!)
    const leaderDirs = [
      { dx: 0, dy: 1, start: boxHalfH + 3, norm: 1 },
      { dx: 0, dy: -1, start: boxHalfH + 3, norm: 1 },
      { dx: -1, dy: 0, start: boxHalfW + 3, norm: 1 },
      { dx: 1, dy: 0, start: boxHalfW + 3, norm: 1 },
      { dx: -1, dy: 1, start: Math.round(Math.hypot(boxHalfW, boxHalfH)) + 2, norm: 1.414 },
      { dx: 1, dy: 1, start: Math.round(Math.hypot(boxHalfW, boxHalfH)) + 2, norm: 1.414 },
      { dx: -1, dy: -1, start: Math.round(Math.hypot(boxHalfW, boxHalfH)) + 2, norm: 1.414 },
      { dx: 1, dy: -1, start: Math.round(Math.hypot(boxHalfW, boxHalfH)) + 2, norm: 1.414 }
    ];
    let bestDir = null, bestLeaderScore = 0;
    for (const dir of leaderDirs) {
      let score = 0;
      const ux = dir.dx / dir.norm, uy = dir.dy / dir.norm;
      const pxPerp = -uy, pyPerp = ux;
      for (let d = dir.start; d <= dir.start + 22; d += 2) {
        const sx = tx + ux * d, sy = ty + uy * d;
        if (
          isDarkLinePx(sx, sy) ||
          isDarkLinePx(sx + pxPerp * 2, sy + pyPerp * 2) ||
          isDarkLinePx(sx - pxPerp * 2, sy - pyPerp * 2) ||
          isDarkLinePx(sx + pxPerp * 4, sy + pyPerp * 4) ||
          isDarkLinePx(sx - pxPerp * 4, sy - pyPerp * 4)
        ) {
          score++;
        }
      }
      if (score > bestLeaderScore) {
        bestLeaderScore = score;
        bestDir = { ux, uy, pxPerp, pyPerp, start: dir.start };
      }
    }

    let hit = null;
    // Se encontrou linha de chamada clara (>= 3 pontos), segue exatamente nessa direção (reta ou diagonal!) até tocar o tubo
    if (bestDir && bestLeaderScore >= 3) {
      for (let dist = bestDir.start; dist <= maxSearch && !hit; dist += 2) {
        const sx = tx + bestDir.ux * dist, sy = ty + bestDir.uy * dist;
        for (const off of [3, -3, 0]) {
          const px = sx + bestDir.pxPerp * off;
          const py = sy + bestDir.pyPerp * off;
          if (isPipeColor(classifyPipePixel(data, w, h, px, py))) {
            hit = { x: px, y: py };
            break;
          }
        }
      }
    }

    // 2) Fallback: busca radial nas 8 direções caso a linha de chamada seja diagonal
    if (!hit) {
      const dirs = [[0, 1], [0, -1], [-1, 0], [1, 0], [-1, 1], [1, 1], [-1, -1], [1, -1]];
      for (let dist = 8; dist <= maxSearch && !hit; dist += 2) {
        for (const [dx, dy] of dirs) {
          const sx = tx + dx * dist, sy = ty + dy * dist;
          if (isPipeColor(classifyPipePixel(data, w, h, sx, sy))) {
            hit = { x: sx, y: sy };
            break;
          }
        }
      }
    }
    if (!hit) return null;
    return traceSpoolBoundsFromPoint(hit.x, hit.y, tagObj);
  }

  function autoTraceAllActiveSpoolsOnPrancha() {
    const key = getActivePranchaKey();
    pranchaTags.forEach((t, idx) => {
      const tk = normalizeTag(t.tag);
      const sp = findSpoolByTag(t.tag);
      if (!sp || !sp.status || sp.status === 'not-started') return;
      const cacheKey = `${key}::${tk}::${idx}`;
      const existing = autoTracedByTag.get(cacheKey);
      const stDate = extractDateYmd(sp.installedDate || sp.statusDate || sp.completedDate || sp.updatedAt);
      if (existing) {
        existing.status = sp.status;
        existing.statusDate = stDate;
        return;
      }
      const traced = traceTagPipeGeometry(t);
      if (!traced) return;
      autoTracedByTag.set(cacheKey, {
        id: `auto_${tk}_${idx}`,
        pranchaKey: key,
        kind: 'pipe',
        points: traced.points,
        thickness: traced.thickness,
        hasTee: !!traced.hasTee,
        linkedTag: t.tag,
        label: `Spool TAG ${t.tag}`,
        status: sp.status,
        statusDate: stDate,
        isAutoTraced: true
      });
    });
  }

  function autoTraceAndSavePipeForTag(tag, dbStatus, statusDate = todayLocalStr()) {
    const key = getActivePranchaKey();
    const tk = normalizeTag(tag);
    // Atualiza qualquer marcação manual já vinculada a esta TAG
    let updatedManual = false;
    Object.values(markupsMap).forEach(m => {
      if (isMarkupOnActivePrancha(m) && m.kind === 'pipe' && normalizeTag(m.linkedTag) === tk) {
        m.status = dbStatus;
        m.statusDate = statusDate;
        m.updatedAt = new Date().toISOString();
        updatedManual = true;
      }
    });
    if (updatedManual) {
      scheduleMarkupsSync();
      renderPranchaMarkups();
      return true;
    }

    // Traça TODAS as ocorrências desta TAG na prancha (Planta + Cortes!)
    let tracedAny = false;
    pranchaTags.forEach((t, idx) => {
      if (normalizeTag(t.tag) !== tk) return;
      const traced = traceTagPipeGeometry(t);
      if (!traced) return;
      tracedAny = true;
      autoTracedByTag.set(`${key}::${tk}::${idx}`, {
        id: `auto_${tk}_${idx}`,
        pranchaKey: key,
        kind: 'pipe',
        points: traced.points,
        thickness: traced.thickness,
        hasTee: !!traced.hasTee,
        linkedTag: t.tag,
        label: `Spool TAG ${t.tag}`,
        status: dbStatus,
        statusDate,
        isAutoTraced: true
      });
    });
    renderPranchaMarkups();
    return tracedAny;
  }

  /* ================= Camada SVG de Marca-Texto (Tubos & Cavaletes) ================= */
  function clientToPranchaPct(clientX, clientY) {
    const vp = $('pvViewport');
    if (!vp || !pranchaBaseW || !pranchaBaseH) return null;
    const rect = vp.getBoundingClientRect();
    const sx = (clientX - rect.left - pranchaPanX) / pranchaZoom;
    const sy = (clientY - rect.top - pranchaPanY) / pranchaZoom;
    return {
      xPct: Math.max(0, Math.min(1, sx / pranchaBaseW)),
      yPct: Math.max(0, Math.min(1, sy / pranchaBaseH))
    };
  }

  function detectNearbyEquipmentLabel(xPct, yPct, wPct, hPct) {
    const cx = xPct + wPct / 2, cy = yPct + hPct / 2;
    let best = null, bestD = 0.12;
    for (const it of pranchaTextItems) {
      if (!/(CRAH|FAN\s*WALL|FW-|CDU|RMU|SHAFT|BOMBA|CHILLER)/i.test(it.str)) continue;
      const d = Math.hypot(it.xPct - cx, it.yPct - cy);
      if (d < bestD) { bestD = d; best = it.str; }
    }
    return best || '';
  }

  function detectNearbySpoolTag(xPct, yPct) {
    let best = null, bestD = 0.035;
    for (const t of pranchaTags) {
      const d = Math.hypot(t.xPct - xPct, t.yPct - yPct);
      if (d < bestD) { bestD = d; best = t.tag; }
    }
    return best || '';
  }

  function renderPranchaMarkups() {
    const svg = $('pvMarkupSvg');
    if (!svg) return;
    svg.setAttribute('viewBox', `0 0 ${pranchaBaseW} ${pranchaBaseH}`);
    const list = getActivePranchaMarkups();
    const parts = [];

    for (const m of list) {
      const isSel = pranchaSelectedMarkupId === m.id;
      if (m.kind === 'text' && String(m.text || '').trim()) {
        const lines = String(m.text).split(/\r?\n/).filter((l, idx, arr) => l.length > 0 || (idx > 0 && idx < arr.length - 1));
        if (!lines.length) continue;
        const fontSz = Math.max(5, Math.min(28, Number(m.fontSize) || 11));
        const lineH = fontSz * 1.28;
        const padX = fontSz * 0.48;
        const padY = fontSz * 0.34;
        const maxChars = Math.max(...lines.map(l => l.length), 1);
        const boxW = Math.max(fontSz * 2.2, maxChars * fontSz * 0.58 + padX * 2);
        const boxH = lines.length * lineH + padY * 2;
        const x = (Number(m.xPct) || 0) * pranchaBaseW;
        const y = (Number(m.yPct) || 0) * pranchaBaseH;
        const col = m.color || '#dc2626';
        const borderW = Math.max(0.8, fontSz * 0.11);
        const tspans = lines.map((ln, idx) =>
          `<tspan x="${(x + padX).toFixed(1)}" dy="${idx === 0 ? (padY + fontSz * 0.88).toFixed(1) : lineH.toFixed(1)}">${escHtml(ln)}</tspan>`
        ).join('');
        parts.push(`<g class="pv-mk-text ${isSel ? 'is-sel' : ''}" data-mk-id="${escHtml(m.id)}" data-mk-kind="text">
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH.toFixed(1)}" rx="${Math.max(2, fontSz * 0.28).toFixed(1)}" fill="#ffffff" fill-opacity="0.93" stroke="${col}" stroke-width="${borderW.toFixed(1)}" />
          <text x="${(x + padX).toFixed(1)}" y="${y.toFixed(1)}" fill="${col}" stroke="none" font-size="${fontSz.toFixed(1)}" font-weight="700" font-family="system-ui, -apple-system, Segoe UI, sans-serif">${tspans}</text>
        </g>`);
        continue;
      }
      const stKey = getMarkupVisualStatusKey(m);
      if (!matchesStatusFilter(stKey) || !matchesKindFilter(m)) continue;
      const st = STATUS_META[stKey] || STATUS_META['not-started'];
      const strokeW = Math.max(0.8, Math.min(10, (m.thickness || 1.4)));
      if (m.kind === 'pipe' && Array.isArray(m.points) && m.points.length >= 2) {
        const ptsAttr = m.points.map(([xp, yp]) => `${(xp * pranchaBaseW).toFixed(1)},${(yp * pranchaBaseH).toFixed(1)}`).join(' ');
        parts.push(`<polyline class="pv-mk-pipe ${isSel ? 'is-sel' : ''}" data-mk-id="${escHtml(m.id)}" points="${ptsAttr}" stroke="${st.stroke}" stroke-width="${strokeW}" stroke-linecap="butt" stroke-linejoin="round" fill="none" />`);
      } else if (m.kind === 'region' && Array.isArray(m.rect) && m.rect.length === 4) {
        const [rx, ry, rw, rh] = m.rect;
        const x = rx * pranchaBaseW, y = ry * pranchaBaseH, w = rw * pranchaBaseW, h = rh * pranchaBaseH;
        const borderW = Math.max(0.8, Math.min(2.8, Math.min(w, h) * 0.035));
        const fontSz = Math.max(4, Math.min(11, Math.min(w, h) * 0.20));
        parts.push(`<g class="pv-mk-region ${isSel ? 'is-sel' : ''}" data-mk-id="${escHtml(m.id)}">
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.max(1.5, borderW).toFixed(1)}" fill="${st.stroke}" fill-opacity="0.24" stroke="${st.stroke}" stroke-width="${borderW.toFixed(1)}" stroke-dasharray="${(borderW * 2.5).toFixed(1)} ${(borderW * 1.4).toFixed(1)}" />
          ${m.label ? `<text x="${(x + 3).toFixed(1)}" y="${(y + fontSz + 2).toFixed(1)}" fill="${st.css}" stroke="none" font-size="${fontSz.toFixed(1)}" font-weight="700" font-family="system-ui, -apple-system, sans-serif">${escHtml(st.icon + ' ' + m.label)}</text>` : ''}
        </g>`);
      }
    }

    // Prévia ao vivo enquanto arrasta ou clica nas curvas para desenhar tubo / cavalete
    if (draftShape) {
      const stKey = pranchaMarkStatus === 'installed-prev' ? 'installed' : (pranchaMarkStatus === 'installed' ? 'installed-today' : pranchaMarkStatus);
      const st = STATUS_META[stKey] || STATUS_META['installed-today'];
      if (draftShape.kind === 'pipe' && Array.isArray(draftShape.points) && draftShape.points.length) {
        const previewPts = [...draftShape.points, [draftShape.curX, draftShape.curY]];
        const ptsAttr = previewPts.map(([xp, yp]) => `${(xp * pranchaBaseW).toFixed(1)},${(yp * pranchaBaseH).toFixed(1)}`).join(' ');
        parts.push(`<polyline points="${ptsAttr}" stroke="${st.stroke}" stroke-width="${pranchaPipeThickness}" stroke-linecap="butt" stroke-linejoin="round" stroke-opacity="0.72" fill="none" />`);
        const dotR = Math.max(1.2, Math.min(3.2, pranchaPipeThickness * 0.75));
        for (const [xp, yp] of draftShape.points) {
          parts.push(`<circle cx="${(xp * pranchaBaseW).toFixed(1)}" cy="${(yp * pranchaBaseH).toFixed(1)}" r="${dotR.toFixed(1)}" fill="#ffffff" stroke="${st.stroke}" stroke-width="${Math.max(0.6, dotR * 0.45).toFixed(1)}" />`);
        }
      } else if (draftShape.kind === 'region') {
        const x = Math.min(draftShape.x1, draftShape.x2) * pranchaBaseW;
        const y = Math.min(draftShape.y1, draftShape.y2) * pranchaBaseH;
        const w = Math.abs(draftShape.x2 - draftShape.x1) * pranchaBaseW;
        const h = Math.abs(draftShape.y2 - draftShape.y1) * pranchaBaseH;
        parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${st.stroke}" fill-opacity="0.24" stroke="${st.stroke}" stroke-width="${Math.max(0.8, 2.2 / Math.max(pranchaZoom, 0.8)).toFixed(1)}" stroke-dasharray="4 2" />`);
      }
    }

    svg.innerHTML = parts.join('');
    svg.querySelectorAll('[data-mk-id]').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        const id = el.dataset.mkId;
        const store = getActiveMarkupsStore();
        const m = store[id] || Array.from(autoTracedByTag.values()).find(x => x.id === id);
        if (!m) return;
        if (pranchaTool === 'mark' && m.kind !== 'text') {
          if (m.linkedTag) {
            const curPrancha = getCurrentPranchaObj();
            applyStatusToTag(m.linkedTag, pranchaMarkStatus, curPrancha ? `${curPrancha.pavimento} · ${curPrancha.area}` : '');
          } else {
            updateMarkupStatus(id, pranchaMarkStatus);
          }
          return;
        }
        if (m.isAutoTraced && m.linkedTag) {
          const curPrancha = getCurrentPranchaObj();
          onPranchaTagClick(m.linkedTag, curPrancha ? `${curPrancha.pavimento} · ${curPrancha.area}` : '');
          return;
        }
        pranchaSelectedMarkupId = id;
        pranchaSelectedTag = m.linkedTag || null;
        renderPranchaMarkups();
        showMarkupInspectorCard(m);
      });
      el.addEventListener('contextmenu', e => {
        const id = el.dataset.mkId;
        if (!getActiveMarkupsStore()[id]) return;
        e.preventDefault();
        e.stopPropagation();
        deleteMarkupById(id);
      });
    });
    updateMarkupPopoverPosition();
  }

  function deleteMarkupById(id) {
    const store = getActiveMarkupsStore();
    const m = store[id];
    if (!m || m.deleted) return;
    m.deleted = true;
    m.updatedAt = new Date().toISOString();
    persistActiveMarkups();
    if (pranchaSelectedMarkupId === id) {
      pranchaSelectedMarkupId = null;
      if ($('pvTagCard')) $('pvTagCard').hidden = true;
    }
    const pop = $('pvMarkupPopover');
    if (pop) pop.hidden = true;
    renderPranchaMarkups();
    if (isCopyMode()) renderCopyBanner();
    setStatusMsg(`Marcação "${m.label || (m.kind === 'region' ? 'Cavalete' : 'Tubo')}" cancelada.`);
  }

  function updateMarkupPopoverPosition() {
    const pop = $('pvMarkupPopover');
    const vp = $('pvViewport');
    if (!pop || !vp) return;
    const store = getActiveMarkupsStore();
    const m = pranchaSelectedMarkupId ? store[pranchaSelectedMarkupId] : null;
    if (!m || !isMarkupOnActivePrancha(m)) {
      pop.hidden = true;
      return;
    }
    let axPct = 0.5, ayPct = 0.5;
    if (m.kind === 'text') {
      axPct = Number(m.xPct) || 0.5;
      ayPct = Number(m.yPct) || 0.5;
    } else if (m.kind === 'region' && Array.isArray(m.rect) && m.rect.length === 4) {
      axPct = m.rect[0] + m.rect[2];
      ayPct = m.rect[1];
    } else if (m.kind === 'pipe' && Array.isArray(m.points) && m.points.length >= 2) {
      const [p1, p2] = m.points;
      axPct = (p1[0] + p2[0]) / 2;
      ayPct = Math.min(p1[1], p2[1]);
    }
    const px = axPct * pranchaBaseW * pranchaZoom + pranchaPanX;
    const py = ayPct * pranchaBaseH * pranchaZoom + pranchaPanY;
    const vw = vp.clientWidth || 600;
    const vh = vp.clientHeight || 400;
    const clampedX = Math.max(96, Math.min(vw - 96, px));
    const clampedY = Math.max(44, Math.min(vh - 20, py));

    if (pop.dataset.mkId !== m.id) {
      pop.dataset.mkId = m.id;
      if (m.kind === 'text') {
        pop.innerHTML = `
          <div class="pv-mk-pop-grp">
            <button type="button" class="pv-mk-act-btn is-blue" id="pvMkQuickEditText" title="Editar esta anotação">✏️ Editar</button>
            <button type="button" class="pv-mk-del-btn" id="pvMkQuickDel" title="Apagar esta anotação">✕ Apagar</button>
          </div>
        `;
        const btnEdit = $('pvMkQuickEditText');
        if (btnEdit) btnEdit.onclick = ev => { ev.stopPropagation(); openInlineTextNoteEditor(m.xPct, m.yPct, m); };
        const btnDel = $('pvMkQuickDel');
        if (btnDel) btnDel.onclick = ev => { ev.stopPropagation(); deleteMarkupById(m.id); };
      } else {
        pop.innerHTML = `
          <div class="pv-mk-pop-grp">
            <button type="button" class="pv-mk-act-btn is-blue" id="pvMkQuickToday" title="Marcar como Instalado Hoje (Azul)">🔵 Hoje</button>
            <button type="button" class="pv-mk-act-btn is-green" id="pvMkQuickPrev" title="Marcar como Instalado Anterior (Verde)">🟢 Anterior</button>
            <button type="button" class="pv-mk-del-btn" id="pvMkQuickDel" title="Cancelar esta marcação">✕ Cancelar</button>
          </div>
        `;
        const btnToday = $('pvMkQuickToday');
        if (btnToday) btnToday.onclick = ev => { ev.stopPropagation(); updateMarkupStatus(m.id, 'installed-today'); };
        const btnPrev = $('pvMkQuickPrev');
        if (btnPrev) btnPrev.onclick = ev => { ev.stopPropagation(); updateMarkupStatus(m.id, 'installed-prev'); };
        const btnDel = $('pvMkQuickDel');
        if (btnDel) btnDel.onclick = ev => { ev.stopPropagation(); deleteMarkupById(m.id); };
      }
    }
    pop.style.left = clampedX.toFixed(1) + 'px';
    pop.style.top = clampedY.toFixed(1) + 'px';
    pop.hidden = false;
  }

  function updateMarkupStatus(id, newStatus) {
    const store = getActiveMarkupsStore();
    const m = store[id];
    if (!m) return;
    const isPrev = newStatus === 'installed-prev';
    const isToday = newStatus === 'installed-today';
    const isTodayRec = newStatus === 'received-today';
    const isPrevRec = newStatus === 'received';
    const dbStatus = (isPrev || isToday) ? 'installed' : ((isTodayRec || isPrevRec) ? 'received' : newStatus);
    const targetDate = (isPrev || isPrevRec) ? yesterdayLocalStr() : todayLocalStr();
    if (m.linkedTag) {
      const curPrancha = getCurrentPranchaObj();
      applyStatusToTag(m.linkedTag, newStatus, curPrancha ? `${curPrancha.pavimento} · ${curPrancha.area}` : '');
    }
    m.status = dbStatus;
    m.statusDate = targetDate;
    m.updatedAt = new Date().toISOString();
    persistActiveMarkups();
    renderPranchaMarkups();
    if (isCopyMode()) renderCopyBanner();
    const stKey = getMarkupVisualStatusKey(m);
    const st = STATUS_META[stKey] || STATUS_META['not-started'];
    setStatusMsg(`${m.label || (m.kind === 'region' ? 'Cavalete' : 'Tubo')} marcado como ${st.icon} ${st.label}.`);
    if (pranchaSelectedMarkupId === id) showMarkupInspectorCard(m);
  }

  const TEXT_NOTE_COLORS = [
    { hex: '#dc2626', label: 'Vermelho' },
    { hex: '#1d4ed8', label: 'Azul' },
    { hex: '#15803d', label: 'Verde' },
    { hex: '#d97706', label: 'Laranja' },
    { hex: '#7c3aed', label: 'Roxo' },
    { hex: '#0f172a', label: 'Preto' }
  ];

  function closeInlineTextNoteEditor() {
    const pop = $('pvTextEditorPop');
    if (pop) {
      pop.hidden = true;
      pop.innerHTML = '';
    }
  }

  function openInlineTextNoteEditor(xPct, yPct, existingMarkup = null) {
    const pop = $('pvTextEditorPop');
    const vp = $('pvViewport');
    if (!pop || !vp) return;
    let chosenColor = existingMarkup?.color || pranchaTextColor || '#dc2626';
    let chosenSize = Number(existingMarkup?.fontSize) || pranchaTextSize || 11;

    const px = xPct * pranchaBaseW * pranchaZoom + pranchaPanX;
    const py = yPct * pranchaBaseH * pranchaZoom + pranchaPanY;
    const vw = vp.clientWidth || 600;
    const vh = vp.clientHeight || 400;
    const left = Math.max(12, Math.min(vw - 292, px));
    const top = Math.max(12, Math.min(vh - 185, py));

    pop.innerHTML = `
      <div class="pv-text-ed-head">
        <strong>${existingMarkup ? '✏️ Editar Anotação' : '📝 Escrever na Planta'}</strong>
        <button type="button" class="pv-card-x" id="pvTextEdClose" aria-label="Fechar">×</button>
      </div>
      <textarea id="pvTextEdInput" rows="3" placeholder="Digite a anotação... (Enter salva · Shift+Enter quebra linha)">${escHtml(existingMarkup?.text || '')}</textarea>
      <div class="pv-text-ed-opts">
        <div class="pv-text-ed-colors">
          ${TEXT_NOTE_COLORS.map(c => `<button type="button" class="pv-color-dot ${c.hex === chosenColor ? 'on' : ''}" data-tc="${c.hex}" style="background:${c.hex};" title="${c.label}"></button>`).join('')}
        </div>
        <div class="pv-text-ed-sizes">
          <button type="button" class="pv-btn small ${chosenSize <= 9 ? 'on' : ''}" data-ts="8" title="Texto pequeno">P</button>
          <button type="button" class="pv-btn small ${chosenSize > 9 && chosenSize <= 13 ? 'on' : ''}" data-ts="11" title="Texto médio">M</button>
          <button type="button" class="pv-btn small ${chosenSize > 13 ? 'on' : ''}" data-ts="16" title="Texto grande">G</button>
        </div>
      </div>
      <div class="pv-text-ed-foot">
        <button type="button" class="pv-btn small" id="pvTextEdCancel">Cancelar</button>
        <button type="button" class="pv-btn small primary" id="pvTextEdSave">💾 Salvar</button>
      </div>
    `;
    pop.style.left = `${left.toFixed(0)}px`;
    pop.style.top = `${top.toFixed(0)}px`;
    pop.hidden = false;

    const input = $('pvTextEdInput');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }

    pop.querySelectorAll('[data-tc]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        chosenColor = btn.dataset.tc;
        pranchaTextColor = chosenColor;
        pop.querySelectorAll('[data-tc]').forEach(b => b.classList.toggle('on', b.dataset.tc === chosenColor));
        document.querySelectorAll('[data-pv-tcolor]').forEach(b => b.classList.toggle('on', b.dataset.pvTcolor === chosenColor));
      };
    });
    pop.querySelectorAll('[data-ts]').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        chosenSize = parseFloat(btn.dataset.ts) || 11;
        pranchaTextSize = chosenSize;
        pop.querySelectorAll('[data-ts]').forEach(b => b.classList.toggle('on', parseFloat(b.dataset.ts) === chosenSize));
        document.querySelectorAll('[data-pv-tsize]').forEach(b => b.classList.toggle('on', parseFloat(b.dataset.pvTsize) === chosenSize));
      };
    });

    const commit = () => {
      const val = String(input?.value || '').trim();
      closeInlineTextNoteEditor();
      if (!val) {
        if (existingMarkup) deleteMarkupById(existingMarkup.id);
        return;
      }
      const store = getActiveMarkupsStore();
      const now = new Date().toISOString();
      const curPrancha = getCurrentPranchaObj();
      if (existingMarkup && store[existingMarkup.id]) {
        const m = store[existingMarkup.id];
        m.text = val;
        m.label = val.split(/\r?\n/)[0].slice(0, 40);
        m.color = chosenColor;
        m.fontSize = chosenSize;
        m.updatedAt = now;
        persistActiveMarkups();
        renderPranchaMarkups();
        if (pranchaSelectedMarkupId === m.id) showMarkupInspectorCard(m);
        if (isCopyMode()) renderCopyBanner();
        setStatusMsg(`📝 Anotação atualizada.`);
      } else {
        const id = 'mk_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
        store[id] = {
          id,
          pranchaKey: getActivePranchaKey(),
          pranchaCode: curPrancha?.code || '',
          pageNum: pranchaPageNum,
          kind: 'text',
          xPct,
          yPct,
          text: val,
          label: val.split(/\r?\n/)[0].slice(0, 40),
          color: chosenColor,
          fontSize: chosenSize,
          status: 'note',
          updatedAt: now
        };
        pranchaSelectedMarkupId = id;
        persistActiveMarkups();
        renderPranchaMarkups();
        if (isCopyMode()) renderCopyBanner();
        setStatusMsg(`📝 Anotação adicionada na planta. Arraste o texto para reposicionar.`);
      }
    };

    if ($('pvTextEdClose')) $('pvTextEdClose').onclick = ev => { ev.stopPropagation(); closeInlineTextNoteEditor(); };
    if ($('pvTextEdCancel')) $('pvTextEdCancel').onclick = ev => { ev.stopPropagation(); closeInlineTextNoteEditor(); };
    if ($('pvTextEdSave')) $('pvTextEdSave').onclick = ev => { ev.stopPropagation(); commit(); };
    if (input) {
      input.onkeydown = ev => {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          closeInlineTextNoteEditor();
        } else if (ev.key === 'Enter' && !ev.shiftKey) {
          ev.preventDefault();
          commit();
        }
      };
    }
  }

  function showMarkupInspectorCard(m) {
    const card = $('pvTagCard');
    if (!card || !m) return;
    if (m.kind === 'text') {
      const col = m.color || '#dc2626';
      const fsz = Number(m.fontSize) || 11;
      card.innerHTML = `
        <div class="pv-card-head">
          <div>
            <span class="pv-st-badge" style="background:#f8fafc;color:${col};border-color:${col};">📝 Anotação Livre</span>
            <h3>Texto na Planta</h3>
          </div>
          <button type="button" class="pv-card-x" id="pvTagCardClose" aria-label="Fechar">×</button>
        </div>
        <div class="pv-obs-box" style="margin-top:4px;">
          <label for="pvMkTextEdit">Conteúdo do texto</label>
          <textarea id="pvMkTextEdit" rows="3" placeholder="Digite o texto...">${escHtml(m.text || '')}</textarea>
          <div class="pv-text-ed-opts" style="margin-top:6px;">
            <div class="pv-text-ed-colors">
              ${TEXT_NOTE_COLORS.map(c => `<button type="button" class="pv-color-dot ${c.hex === col ? 'on' : ''}" data-mk-tc="${c.hex}" style="background:${c.hex};" title="${c.label}"></button>`).join('')}
            </div>
            <div class="pv-text-ed-sizes">
              <button type="button" class="pv-btn small ${fsz <= 9 ? 'on' : ''}" data-mk-ts="8">P</button>
              <button type="button" class="pv-btn small ${fsz > 9 && fsz <= 13 ? 'on' : ''}" data-mk-ts="11">M</button>
              <button type="button" class="pv-btn small ${fsz > 13 ? 'on' : ''}" data-mk-ts="16">G</button>
            </div>
          </div>
          <small style="display:block;color:#64748b;margin-top:6px;">💡 Arraste o texto direto na planta para mudar de lugar.</small>
        </div>
        <div class="pv-card-actions" style="margin-top:10px;">
          <button type="button" class="pv-btn primary" id="pvMkTextSave">💾 Salvar Texto</button>
          <button type="button" class="pv-btn" id="pvMkDelete" style="color:#b91c1c;border-color:#fca5a5;">🗑️ Apagar</button>
        </div>
      `;
      card.dataset.activeKey = `mk:${m.id}`;
      card.hidden = false;
      $('pvTagCardClose').onclick = () => {
        card.hidden = true;
        pranchaSelectedMarkupId = null;
        renderPranchaMarkups();
      };
      card.querySelectorAll('[data-mk-tc]').forEach(btn => {
        btn.onclick = () => {
          m.color = btn.dataset.mkTc;
          m.updatedAt = new Date().toISOString();
          persistActiveMarkups();
          renderPranchaMarkups();
          showMarkupInspectorCard(m);
        };
      });
      card.querySelectorAll('[data-mk-ts]').forEach(btn => {
        btn.onclick = () => {
          m.fontSize = parseFloat(btn.dataset.mkTs) || 11;
          m.updatedAt = new Date().toISOString();
          persistActiveMarkups();
          renderPranchaMarkups();
          showMarkupInspectorCard(m);
        };
      });
      const saveTxt = () => {
        const val = String($('pvMkTextEdit')?.value || '').trim();
        if (!val) { deleteMarkupById(m.id); return; }
        m.text = val;
        m.label = val.split(/\r?\n/)[0].slice(0, 40);
        m.updatedAt = new Date().toISOString();
        persistActiveMarkups();
        renderPranchaMarkups();
        if (typeof toast === 'function') toast('Anotação atualizada!');
      };
      $('pvMkTextSave').onclick = saveTxt;
      if ($('pvMkTextEdit')) {
        $('pvMkTextEdit').onkeydown = ev => {
          if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
            ev.preventDefault();
            saveTxt();
          }
        };
      }
      $('pvMkDelete').onclick = () => deleteMarkupById(m.id);
      const mkNotesInput = $('pvMkNotesInput');
      const mkNotesSave = $('pvMkNotesSaveBtn');
      const mkNotesClear = $('pvMkNotesClearBtn');
      const saveMkNotes = (val) => {
        m.notes = String(val || '').trim();
        m.updatedAt = new Date().toISOString();
        persistActiveMarkups();
        renderPranchaMarkups();
        showMarkupInspectorCard(m);
        if (typeof toast === 'function') toast(m.notes ? '💬 Observação salva!' : 'Observação removida.');
      };
      if (mkNotesSave && mkNotesInput) {
        mkNotesSave.onclick = () => saveMkNotes(mkNotesInput.value);
        mkNotesInput.onkeydown = ev => {
          if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
            ev.preventDefault();
            saveMkNotes(mkNotesInput.value);
          }
        };
      }
      if (mkNotesClear) mkNotesClear.onclick = () => saveMkNotes('');
      return;
    }
    const stKey = getMarkupVisualStatusKey(m);
    const st = STATUS_META[stKey] || STATUS_META['not-started'];
    const kindLabel = m.kind === 'region' ? '🔧 Cavalete / Região' : (m.linkedTag ? `🧵 Tubo (TAG ${m.linkedTag})` : '📏 Tubo ≤ 2" / Encaminhamento');

    card.innerHTML = `
      <div class="pv-card-head">
        <div>
          <span class="pv-st-badge" style="background:${st.bg};color:${st.css};border-color:${st.border};">${st.icon} ${st.label}</span>
          <h3>${escHtml(m.label || kindLabel)}</h3>
        </div>
        <button type="button" class="pv-card-x" id="pvTagCardClose" aria-label="Fechar">×</button>
      </div>
      <dl class="pv-card-dl">
        <dt>Tipo</dt><dd>${escHtml(kindLabel)}</dd>
        <dt>Data</dt><dd>${escHtml(m.statusDate || extractDateYmd(m.updatedAt) || '—')}</dd>
        ${m.linkedTag ? `<dt>TAG Spool</dt><dd>${escHtml(m.linkedTag)} (sincronizado)</dd>` : ''}
      </dl>
      <div class="pv-st-grid">
        <button type="button" class="pv-st-btn ${stKey === 'installed-today' ? 'active-green' : ''}" data-mk-st="installed-today">🔵 Inst. Hoje</button>
        <button type="button" class="pv-st-btn ${stKey === 'installed' ? 'active-green' : ''}" data-mk-st="installed-prev">🟢 Instalado</button>
        <button type="button" class="pv-st-btn ${stKey === 'received-today' ? 'active-amber' : ''}" data-mk-st="received-today">🟠 Rec. Hoje</button>
        <button type="button" class="pv-st-btn ${stKey === 'received' ? 'active-amber' : ''}" data-mk-st="received">🟡 Recebido</button>
        <button type="button" class="pv-st-btn ${stKey === 'rejected' ? 'active-red' : ''}" data-mk-st="rejected">🔴 Reprovar</button>
        <button type="button" class="pv-st-btn ${stKey === 'not-started' ? 'active-gray' : ''}" data-mk-st="not-started">⚪ Pendente</button>
      </div>
      <div class="pv-obs-box">
        <label for="pvMkNotesInput">💬 Observação</label>
        <textarea id="pvMkNotesInput" rows="2" placeholder="Observação deste ${m.kind === 'region' ? 'cavalete / região' : 'trecho de tubo'}...">${escHtml(m.notes || '')}</textarea>
        <div class="pv-obs-actions">
          <button type="button" class="pv-btn small primary" id="pvMkNotesSaveBtn">💾 Salvar Obs.</button>
          ${m.notes ? `<button type="button" class="pv-btn small" id="pvMkNotesClearBtn" title="Limpar observação">✕ Limpar</button>` : ''}
        </div>
      </div>
      <div class="pv-card-actions">
        <button type="button" class="pv-btn" id="pvMkRename">✏️ Nome / TAG</button>
        <button type="button" class="pv-btn" id="pvMkDelete" style="color:#b91c1c;border-color:#fca5a5;">🗑️ Apagar</button>
      </div>
    `;
    const prevKey = card.dataset.activeKey || '';
    const nextKey = `mk:${m.id}`;
    const shouldResetScroll = card.hidden || prevKey !== nextKey;
    card.dataset.activeKey = nextKey;
    card.hidden = false;
    if (shouldResetScroll) card.scrollTop = 0;

    $('pvTagCardClose').onclick = () => {
      card.hidden = true;
      pranchaSelectedMarkupId = null;
      renderPranchaMarkups();
    };
    card.querySelectorAll('[data-mk-st]').forEach(btn => {
      btn.onclick = () => updateMarkupStatus(m.id, btn.dataset.mkSt);
    });
    $('pvMkRename').onclick = () => {
      const novo = prompt('Nome do cavalete / encaminhamento (ou número da TAG de 4 dígitos para vincular ao Spool):', m.label || m.linkedTag || '');
      if (novo === null) return;
      const trimmed = novo.trim();
      if (/^\d{4}$/.test(trimmed)) {
        m.linkedTag = trimmed;
        m.label = `TAG ${trimmed}`;
      } else {
        m.label = trimmed;
      }
      m.updatedAt = new Date().toISOString();
      persistActiveMarkups();
      renderPranchaMarkups();
      showMarkupInspectorCard(m);
    };
    $('pvMkDelete').onclick = () => deleteMarkupById(m.id);
    const mkNotesInput = $('pvMkNotesInput');
    const mkNotesSave = $('pvMkNotesSaveBtn');
    const mkNotesClear = $('pvMkNotesClearBtn');
    const saveMkNotes = (val) => {
      m.notes = String(val || '').trim();
      m.updatedAt = new Date().toISOString();
      persistActiveMarkups();
      renderPranchaMarkups();
      showMarkupInspectorCard(m);
      if (typeof toast === 'function') toast(m.notes ? '💬 Observação salva!' : 'Observação removida.');
    };
    if (mkNotesSave && mkNotesInput) {
      mkNotesSave.onclick = () => saveMkNotes(mkNotesInput.value);
      mkNotesInput.onkeydown = ev => {
        if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
          ev.preventDefault();
          saveMkNotes(mkNotesInput.value);
        }
      };
    }
    if (mkNotesClear) mkNotesClear.onclick = () => saveMkNotes('');
  }

  function undoLastMarkup() {
    const store = getActiveMarkupsStore();
    const list = Object.values(store || {})
      .filter(m => isMarkupOnActivePrancha(m))
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    if (!list.length) {
      if (typeof toast === 'function') toast('Nenhuma marcação manual para desfazer nesta prancha.', true);
      setStatusMsg('Nenhuma marcação manual para desfazer nesta prancha.');
      return;
    }
    const last = list[0];
    last.deleted = true;
    last.updatedAt = new Date().toISOString();
    persistActiveMarkups();
    if (pranchaSelectedMarkupId === last.id) {
      pranchaSelectedMarkupId = null;
      if ($('pvTagCard')) $('pvTagCard').hidden = true;
    }
    renderPranchaMarkups();
    if (isCopyMode()) renderCopyBanner();
    setStatusMsg(`Desfeito: ${last.label || 'última marcação'} (${list.length - 1} restante(s)).`);
  }

  function clearAllPranchaMarkups() {
    const list = getActivePranchaMarkups();
    const copy = getActiveCopy();
    const copyTagCount = copy ? Object.values(copy.tagStatuses || {}).filter(t => t && t.status && t.status !== 'not-started').length : 0;
    if (!list.length && !copyTagCount) {
      if (typeof toast === 'function') toast('Não há marcações nesta prancha para limpar.', true);
      return;
    }
    const msg = copy
      ? `Limpar todas as ${list.length} marcações e ${copyTagCount} TAG(s) pintadas desta CÓPIA? (O projeto oficial não é afetado.)`
      : `Limpar todas as ${list.length} marcações de tubos/cavaletes desta prancha? (As TAGs no controle de spools não são apagadas.)`;
    if (!confirm(msg)) return;
    const now = new Date().toISOString();
    list.forEach(m => { m.deleted = true; m.updatedAt = now; });
    if (copy) {
      copy.tagStatuses = {};
    }
    pranchaSelectedMarkupId = null;
    if ($('pvTagCard')) $('pvTagCard').hidden = true;
    persistActiveMarkups();
    renderPranchaMarkups();
    if (copy) {
      renderPranchaHotspots();
      renderPranchaTagsPanel();
      renderCopyBanner();
    }
    setStatusMsg(copy ? 'Todas as marcações desta cópia foram limpas.' : `Todas as ${list.length} marcações desta prancha foram limpas.`);
  }

  function snapPipePoint(prevPt, rawPt, shiftKey) {
    let x2 = rawPt.xPct, y2 = rawPt.yPct;
    if (!shiftKey && prevPt) {
      const dxPx = (x2 - prevPt[0]) * pranchaBaseW;
      const dyPx = (y2 - prevPt[1]) * pranchaBaseH;
      if (Math.abs(dxPx) > Math.abs(dyPx) * 3.5) y2 = prevPt[1];
      else if (Math.abs(dyPx) > Math.abs(dxPx) * 3.5) x2 = prevPt[0];
    }
    return [x2, y2];
  }

  function commitDraftPipe(points) {
    if (!Array.isArray(points) || points.length < 2) return;
    // Remove pontos duplicados muito próximos
    const cleanPts = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const prev = cleanPts[cleanPts.length - 1];
      if (Math.hypot(points[i][0] - prev[0], points[i][1] - prev[1]) > 0.00025) {
        cleanPts.push(points[i]);
      }
    }
    if (cleanPts.length < 2) return;

    const id = 'mk_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const now = new Date().toISOString();
    const curPrancha = getCurrentPranchaObj();

    // Mede automaticamente a espessura real do tubo no início ou meio do primeiro trecho
    let autoThickness = pranchaPipeThickness;
    const p0 = cleanPts[0], p1 = cleanPts[1];
    const measured = measurePipeAtPoint(p0[0] * pranchaBaseW, p0[1] * pranchaBaseH)
      || measurePipeAtPoint(((p0[0] + p1[0]) / 2) * pranchaBaseW, ((p0[1] + p1[1]) / 2) * pranchaBaseH);
    if (measured && measured.thickness) autoThickness = measured.thickness;

    const isPrevInst = pranchaMarkStatus === 'installed-prev';
    const isTodayInst = pranchaMarkStatus === 'installed-today' || pranchaMarkStatus === 'installed';
    const isTodayRec = pranchaMarkStatus === 'received-today';
    const isPrevRec = pranchaMarkStatus === 'received';
    const realDbStatus = (isPrevInst || isTodayInst) ? 'installed' : ((isTodayRec || isPrevRec) ? 'received' : pranchaMarkStatus);
    const realDate = (isPrevInst || isPrevRec) ? yesterdayLocalStr() : todayLocalStr();
    const stLabel = isPrevInst ? '🟢 Instalado' : (isTodayInst ? '🔵 Instalado Hoje' : (isTodayRec ? '🟠 Recebido Hoje' : (STATUS_META[pranchaMarkStatus]?.label || pranchaMarkStatus)));

    const midPt = cleanPts[Math.floor(cleanPts.length / 2)];
    const nearTagRaw = pranchaSelectedTag || detectNearbySpoolTag(midPt[0], midPt[1]);
    const nearTag = nearTagRaw ? resolveScopedTag(nearTagRaw) : null;
    const store = getActiveMarkupsStore();
    store[id] = {
      id,
      pranchaKey: getActivePranchaKey(),
      pageNum: pranchaPageNum,
      kind: 'pipe',
      points: cleanPts,
      thickness: autoThickness,
      linkedTag: nearTag,
      label: nearTag ? `Tubo TAG ${nearTag}` : (cleanPts.length > 2 ? 'Encaminhamento c/ curva' : 'Encaminhamento / Cavalete'),
      status: realDbStatus,
      statusDate: realDate,
      updatedAt: now
    };
    if (nearTag) {
      applyStatusToTag(nearTag, pranchaMarkStatus, curPrancha ? `${curPrancha.pavimento} · ${curPrancha.area}` : '');
    }
    setStatusMsg(nearTag
      ? `Tubo pintado (${cleanPts.length - 1} trecho(s)) e vinculado à TAG ${nearTag} (${stLabel}).`
      : `Encaminhamento pintado (${cleanPts.length - 1} trecho(s) · ${stLabel}).`);
    persistActiveMarkups();
    renderPranchaMarkups();
    if (isCopyMode()) renderCopyBanner();
  }

  function bindViewportPanZoom() {
    const vp = $('pvViewport');
    if (!vp) return;
    let dragging = false, dragMoved = false, dragCaptured = false, dragPointerId = null;
    let startX = 0, startY = 0, origX = 0, origY = 0, downTime = 0, startedOnInteractive = false;
    const activePointers = new Map();
    let pinchState = null;
    let lastTap = { time: 0, x: 0, y: 0 };

    const beginPinch = () => {
      const pts = Array.from(activePointers.values());
      if (pts.length < 2) return;
      const rect = vp.getBoundingClientRect();
      pinchState = {
        dist: Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)),
        midX: (pts[0].x + pts[1].x) / 2 - rect.left,
        midY: (pts[0].y + pts[1].y) / 2 - rect.top,
        zoom: pranchaZoom,
        panX: pranchaPanX,
        panY: pranchaPanY
      };
      dragging = false;
      dragMoved = false;
      dragPointerId = null;
      pranchaInteracting = true;
      clearHiResOverlay();
      vp.classList.add('is-grabbing');
      if (draftShape && draftShape.isDrag) {
        draftShape = null;
        renderPranchaMarkups();
      }
    };

    vp.addEventListener('wheel', e => {
      // Permite zoom com a bolinha do mouse sobre toda a prancha (incluindo sobre TAGs)
      if (e.target.closest('.pv-tag-card')) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = vp.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const delta = e.deltaY !== 0 ? e.deltaY : e.deltaX;
      const factor = delta < 0 ? 1.24 : 1 / 1.24;
      zoomPranchaAt(pranchaZoom * factor, mx, my);
    }, { passive: false, capture: true });

    // Evita que o Safari (iPad) sequestre o gesto de pinça para dar zoom na interface inteira
    vp.addEventListener('gesturestart', e => { e.preventDefault(); }, { passive: false });
    vp.addEventListener('gesturechange', e => { e.preventDefault(); }, { passive: false });

    vp.addEventListener('contextmenu', e => {
      // Botão direito durante traçado de tubo com curvas -> conclui o trecho!
      if (draftShape && draftShape.kind === 'pipe' && !draftShape.isDrag) {
        e.preventDefault();
        e.stopPropagation();
        const pts = draftShape.points.slice();
        draftShape = null;
        if (pts.length >= 2) commitDraftPipe(pts);
        else renderPranchaMarkups();
      }
    });

    vp.addEventListener('pointerdown', e => {
      if (e.target.closest('.pv-tag-card, .pv-mk-popover, .pv-text-editor-pop, .pv-bar, .pv-mark-bar, .pv-touch-zoom, .pv-edge-toggle, .pv-chiller-modal-backdrop, button.pv-card-x')) return;
      if (chillerPinEditMode && e.target.closest('.pv-chiller-pin')) return;

      // Arrastar anotação de texto existente para reposicionar (no modo pan ou texto)
      const hitTextEl = e.target.closest('.pv-mk-text[data-mk-id]');
      if (hitTextEl && e.button === 0 && (pranchaTool === 'pan' || pranchaTool === 'text')) {
        const mkId = hitTextEl.dataset.mkId;
        const store = getActiveMarkupsStore();
        const m = store[mkId];
        if (m && m.kind === 'text') {
          const p = clientToPranchaPct(e.clientX, e.clientY);
          if (p) {
            draggingTextMarkup = {
              id: mkId,
              pointerId: e.pointerId,
              startClientX: e.clientX,
              startClientY: e.clientY,
              origXPct: Number(m.xPct) || 0,
              origYPct: Number(m.yPct) || 0,
              startXPct: p.xPct,
              startYPct: p.yPct,
              moved: false
            };
            try { vp.setPointerCapture(e.pointerId); } catch (_) { }
            e.stopPropagation();
            return;
          }
        }
      }

      // Modo Escrever Texto Livre: clique em qualquer ponto da planta abre editor flutuante
      if (pranchaTool === 'text' && e.button === 0) {
        const p = clientToPranchaPct(e.clientX, e.clientY);
        if (!p) return;
        e.stopPropagation();
        openInlineTextNoteEditor(p.xPct, p.yPct, null);
        return;
      }

      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      // Dois dedos na tela (tablet/celular): pinça para zoom + arrastar com 2 dedos em qualquer modo!
      if (activePointers.size >= 2) {
        beginPinch();
        return;
      }

      // Modo Marcar Tubo: arrastar reto (de tanto a tanto) OU clicar ponto-a-ponto fazendo curvas (L/U/Z)
      if (pranchaTool === 'pipe' && e.button === 0) {
        if (e.target.closest('.pv-hotspot')) return;
        const p = clientToPranchaPct(e.clientX, e.clientY);
        if (!p) return;

        // Já estamos em modo polilinha (clicando nas curvas)?
        if (draftShape && draftShape.kind === 'pipe' && !draftShape.isDrag) {
          const lastPt = draftShape.points[draftShape.points.length - 1];
          const [sx, sy] = snapPipePoint(lastPt, p, e.shiftKey);
          const distScreenPx = Math.hypot((sx - lastPt[0]) * pranchaBaseW * pranchaZoom, (sy - lastPt[1]) * pranchaBaseH * pranchaZoom);

          // Duplo clique ou clique no último ponto -> conclui a polilinha!
          if (e.detail >= 2 || distScreenPx < 7) {
            const pts = draftShape.points.slice();
            if (distScreenPx >= 7) pts.push([sx, sy]);
            draftShape = null;
            if (pts.length >= 2) commitDraftPipe(pts);
            else renderPranchaMarkups();
            return;
          }
          // Adiciona curva/vértice e continua traçando!
          draftShape.points.push([sx, sy]);
          draftShape.curX = sx;
          draftShape.curY = sy;
          setStatusMsg(`🖍️ ${draftShape.points.length} ponto(s) · Clique na próxima curva ou dê duplo clique / botão direito / Enter para concluir (Backspace desfaz curva · Esc cancela).`);
          renderPranchaMarkups();
          return;
        }

        const hitMkEl = e.target.closest('[data-mk-id]');
        draftShape = {
          kind: 'pipe',
          points: [[p.xPct, p.yPct]],
          curX: p.xPct,
          curY: p.yPct,
          isDrag: true,
          startClientX: e.clientX,
          startClientY: e.clientY,
          hitMkId: hitMkEl ? hitMkEl.dataset.mkId : null
        };
        try { vp.setPointerCapture(e.pointerId); } catch (_) { }
        renderPranchaMarkups();
        return;
      }

      // Modo Marcar Cavalete / Região inteira (arrasta retângulo)
      if (pranchaTool === 'region' && e.button === 0) {
        if (e.target.closest('.pv-hotspot')) return;
        const p = clientToPranchaPct(e.clientX, e.clientY);
        if (!p) return;
        const hitMkEl = e.target.closest('[data-mk-id]');
        draftShape = { kind: 'region', x1: p.xPct, y1: p.yPct, x2: p.xPct, y2: p.yPct, hitMkId: hitMkEl ? hitMkEl.dataset.mkId : null };
        try { vp.setPointerCapture(e.pointerId); } catch (_) { }
        renderPranchaMarkups();
        return;
      }

      if (e.target.closest('button') && !e.target.closest('.pv-hotspot')) return;
      startedOnInteractive = Boolean(e.target.closest('.pv-hotspot, .pv-chiller-pin, [data-mk-id]'));
      if (!startedOnInteractive && pranchaSelectedMarkupId) {
        pranchaSelectedMarkupId = null;
        if ($('pvTagCard')) $('pvTagCard').hidden = true;
        renderPranchaMarkups();
      }
      dragging = true;
      dragMoved = false;
      dragCaptured = false;
      dragPointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      origX = pranchaPanX;
      origY = pranchaPanY;
      downTime = Date.now();
      if (!startedOnInteractive) {
        vp.classList.add('is-grabbing');
        try { vp.setPointerCapture(e.pointerId); dragCaptured = true; } catch (_) { }
      }
    });

    vp.addEventListener('pointermove', e => {
      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      // Pinça com 2 dedos (zoom + pan simultâneos centrados nos dedos)
      if (pinchState && activePointers.size >= 2) {
        const pts = Array.from(activePointers.values());
        const rect = vp.getBoundingClientRect();
        const curDist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const curMidX = (pts[0].x + pts[1].x) / 2 - rect.left;
        const curMidY = (pts[0].y + pts[1].y) / 2 - rect.top;
        const newZoom = Math.max(PRANCHA_MIN_ZOOM, Math.min(PRANCHA_MAX_ZOOM, pinchState.zoom * (curDist / pinchState.dist)));
        const scaleRatio = newZoom / pinchState.zoom;
        pranchaPanX = curMidX - (pinchState.midX - pinchState.panX) * scaleRatio;
        pranchaPanY = curMidY - (pinchState.midY - pinchState.panY) * scaleRatio;
        pranchaZoom = newZoom;
        scheduleInteractivePranchaTransform();
        return;
      }

      if (draggingTextMarkup && e.pointerId === draggingTextMarkup.pointerId) {
        const store = getActiveMarkupsStore();
        const m = store[draggingTextMarkup.id];
        if (m) {
          const distPx = Math.hypot(e.clientX - draggingTextMarkup.startClientX, e.clientY - draggingTextMarkup.startClientY);
          if (distPx >= 4) draggingTextMarkup.moved = true;
          if (draggingTextMarkup.moved) {
            const p = clientToPranchaPct(e.clientX, e.clientY);
            if (p) {
              m.xPct = Math.max(0.005, Math.min(0.96, draggingTextMarkup.origXPct + (p.xPct - draggingTextMarkup.startXPct)));
              m.yPct = Math.max(0.005, Math.min(0.96, draggingTextMarkup.origYPct + (p.yPct - draggingTextMarkup.startYPct)));
              renderPranchaMarkups();
            }
          }
        }
        return;
      }

      if (draftShape) {
        const p = clientToPranchaPct(e.clientX, e.clientY);
        if (p) {
          if (draftShape.kind === 'pipe') {
            const lastPt = draftShape.points[draftShape.points.length - 1];
            const [sx, sy] = snapPipePoint(lastPt, p, e.shiftKey);
            draftShape.curX = sx;
            draftShape.curY = sy;
          } else {
            draftShape.x2 = p.xPct;
            draftShape.y2 = p.yPct;
          }
          renderPranchaMarkups();
        }
        return;
      }
      if (!dragging || e.pointerId !== dragPointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!dragMoved && Math.hypot(dx, dy) < (startedOnInteractive ? 7 : 2)) return;
      if (!dragMoved) {
        pranchaInteracting = true;
        clearHiResOverlay();
      }
      dragMoved = true;
      if (!dragCaptured) {
        vp.classList.add('is-grabbing');
        try { vp.setPointerCapture(e.pointerId); dragCaptured = true; } catch (_) { }
      }
      pranchaPanX = origX + dx;
      pranchaPanY = origY + dy;
      scheduleInteractivePranchaTransform();
    });

    const endDrag = (e) => {
      if (draggingTextMarkup && (!e || e.pointerId === draggingTextMarkup.pointerId)) {
        const dtm = draggingTextMarkup;
        draggingTextMarkup = null;
        const store = getActiveMarkupsStore();
        const m = store[dtm.id];
        if (m) {
          if (dtm.moved) {
            m.updatedAt = new Date().toISOString();
            persistActiveMarkups();
            renderPranchaMarkups();
            setStatusMsg('📝 Posição do texto atualizada.');
          } else {
            pranchaSelectedMarkupId = m.id;
            renderPranchaMarkups();
            showMarkupInspectorCard(m);
          }
        }
        return;
      }

      const wasInteractivePanOrPinch = Boolean(pinchState || dragMoved);
      if (e && activePointers.has(e.pointerId)) {
        activePointers.delete(e.pointerId);
      }

      // Se estava em pinça e ainda restou 1 dedo, continua arrastando suavemente sem pulo
      if (pinchState) {
        if (activePointers.size >= 2) {
          beginPinch();
          return;
        }
        pinchState = null;
        if (activePointers.size === 1 && pranchaTool === 'pan') {
          const [remId, remPt] = activePointers.entries().next().value;
          dragging = true;
          dragMoved = true;
          dragCaptured = false;
          dragPointerId = remId;
          startX = remPt.x;
          startY = remPt.y;
          origX = pranchaPanX;
          origY = pranchaPanY;
        } else {
          dragging = false;
          dragPointerId = null;
          pranchaInteracting = false;
          lastViewportDragEndMs = Date.now();
          vp.classList.remove('is-grabbing');
          if (pranchaTransformRaf) { cancelAnimationFrame(pranchaTransformRaf); pranchaTransformRaf = 0; }
          applyPranchaTransform({ interactive: false });
        }
        return;
      }

      if (draftShape && draftShape.kind === 'pipe') {
        if (draftShape.isDrag) {
          const dragPx = e ? Math.hypot(e.clientX - draftShape.startClientX, e.clientY - draftShape.startClientY) : 0;
          if (dragPx >= 10) {
            // Arrastou direto de A até B -> salva trecho reto imediatamente!
            const pts = [draftShape.points[0], [draftShape.curX, draftShape.curY]];
            draftShape = null;
            commitDraftPipe(pts);
          } else if (draftShape.hitMkId && getActiveMarkupsStore()[draftShape.hitMkId]) {
            // Clique simples em cima de uma marcação existente -> abre botão Cancelar marcação
            const store = getActiveMarkupsStore();
            const mkId = draftShape.hitMkId;
            draftShape = null;
            pranchaSelectedMarkupId = mkId;
            pranchaSelectedTag = store[mkId].linkedTag || null;
            renderPranchaMarkups();
            showMarkupInspectorCard(store[mkId]);
          } else {
            // Clique simples em tubo -> ativa modo polilinha com curvas!
            draftShape.isDrag = false;
            setStatusMsg('🖍️ Modo curva ativo: mova o cursor e clique nas curvas do tubo · Duplo clique, botão direito ou Enter para concluir · Esc cancela.');
            renderPranchaMarkups();
          }
        }
        dragging = false;
        dragPointerId = null;
        vp.classList.remove('is-grabbing');
        return;
      }

      if (draftShape && draftShape.kind === 'region') {
        const s = draftShape;
        draftShape = null;
        const store = getActiveMarkupsStore();
        const dx = Math.abs(s.x2 - s.x1), dy = Math.abs(s.y2 - s.y1);
        if (Math.hypot(dx, dy) <= 0.0004 && s.hitMkId && store[s.hitMkId]) {
          pranchaSelectedMarkupId = s.hitMkId;
          pranchaSelectedTag = store[s.hitMkId].linkedTag || null;
          renderPranchaMarkups();
          showMarkupInspectorCard(store[s.hitMkId]);
        } else if (Math.hypot(dx, dy) > 0.0004) {
          const id = 'mk_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
          const now = new Date().toISOString();
          const isPrevInst = pranchaMarkStatus === 'installed-prev';
          const isTodayInst = pranchaMarkStatus === 'installed-today' || pranchaMarkStatus === 'installed';
          const isTodayRec = pranchaMarkStatus === 'received-today';
          const isPrevRec = pranchaMarkStatus === 'received';
          const realDbStatus = (isPrevInst || isTodayInst) ? 'installed' : ((isTodayRec || isPrevRec) ? 'received' : pranchaMarkStatus);
          const realDate = (isPrevInst || isPrevRec) ? yesterdayLocalStr() : todayLocalStr();
          const stLabel = isPrevInst ? '🟢 Instalado' : (isTodayInst ? '🔵 Instalado Hoje' : (isTodayRec ? '🟠 Recebido Hoje' : (STATUS_META[pranchaMarkStatus]?.label || pranchaMarkStatus)));

          const rx = Math.min(s.x1, s.x2), ry = Math.min(s.y1, s.y2);
          const eqLabel = detectNearbyEquipmentLabel(rx, ry, dx, dy) || 'Cavalete / Equipamento';
          store[id] = {
            id,
            pranchaKey: getActivePranchaKey(),
            pageNum: pranchaPageNum,
            kind: 'region',
            rect: [rx, ry, dx, dy],
            linkedTag: '',
            label: eqLabel,
            status: realDbStatus,
            statusDate: realDate,
            updatedAt: now
          };
          setStatusMsg(`Cavalete "${eqLabel}" marcado (${stLabel}).`);
          persistActiveMarkups();
          if (isCopyMode()) renderCopyBanner();
        }
        renderPranchaMarkups();
      }

      // Modo Pintar TAG em prancha sem camada de texto: clique simples sobre uma TAG desenhada permite criar o ponto clicável e já aplicar o status
      if (e && e.type === 'pointerup' && pranchaTool === 'pan' && pranchaMarkMode && !dragMoved && !startedOnInteractive && pranchaTags.length === 0) {
        const pt = clientToPranchaPct(e.clientX, e.clientY);
        if (pt) {
          const curPr = getCurrentPranchaObj();
          const areaName = curPr ? `${curPr.pavimento} · ${curPr.area}` : '';
          const rawTag = prompt('Esta prancha não tem texto selecionável.\nDigite o número da TAG nesta posição (ex.: 8025, 8135):', '');
          const cleanTag = String(rawTag || '').trim().toUpperCase();
          if (cleanTag) {
            const pinId = 'pin_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
            const store = getActiveMarkupsStore();
            store[pinId] = {
              id: pinId,
              pranchaKey: getActivePranchaKey(),
              pageNum: pranchaPageNum,
              kind: 'tag-pin',
              tag: cleanTag,
              xPct: pt.xPct,
              yPct: pt.yPct,
              wPct: 0.022,
              hPct: 0.014,
              updatedAt: new Date().toISOString()
            };
            persistActiveMarkups();
            pranchaTags.push({
              tag: cleanTag,
              baseTag: cleanTag,
              xPct: pt.xPct,
              yPct: pt.yPct,
              wPct: 0.022,
              hPct: 0.014,
              raw: cleanTag,
              isManualPin: true
            });
            onPranchaTagClick(cleanTag, areaName);
          }
        }
      }

      // Duplo toque rápido na tela (tablet/celular) no modo navegação -> aproxima 2,2x no ponto tocado!
      if (e && e.type === 'pointerup' && e.pointerType === 'touch' && pranchaTool === 'pan' && !dragMoved && !startedOnInteractive) {
        const now = Date.now();
        if (now - downTime < 280) {
          if (now - lastTap.time < 340 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 42) {
            const rect = vp.getBoundingClientRect();
            const tx = e.clientX - rect.left;
            const ty = e.clientY - rect.top;
            if (pranchaZoom >= 8) fitPranchaToViewport();
            else zoomPranchaAt(pranchaZoom * 2.2, tx, ty);
            lastTap = { time: 0, x: 0, y: 0 };
          } else {
            lastTap = { time: now, x: e.clientX, y: e.clientY };
          }
        }
      }

      dragging = false;
      dragMoved = false;
      dragCaptured = false;
      dragPointerId = null;
      vp.classList.remove('is-grabbing');
      if (wasInteractivePanOrPinch) {
        pranchaInteracting = false;
        lastViewportDragEndMs = Date.now();
        if (pranchaTransformRaf) { cancelAnimationFrame(pranchaTransformRaf); pranchaTransformRaf = 0; }
        applyPranchaTransform({ interactive: false });
      }
    };
    vp.addEventListener('pointerup', endDrag);
    vp.addEventListener('pointercancel', endDrag);
  }

  /* ================= Painel Lateral da Prancha (TAGs + Importação em Lote) ================= */
  function renderPranchaSidebarList() {
    const el = $('pvPranchaSelect');
    const list = getActiveSheetList();
    const icon = isSupportMode() ? '🔩' : '📐';
    const inCopy = isCopyMode();
    if (el) {
      let optsHtml = list.map(p => {
        const suffix = (!p.customRenamed && p.area) ? ` — ${escHtml(p.area)}` : '';
        return `<option value="${escHtml(p.id)}" ${p.id === activePranchaId ? 'selected' : ''}>${icon} [${escHtml(p.pavimento)}] ${escHtml(p.code)}${suffix}</option>`;
      }).join('');
      if (inCopy && activeCopyDoc) {
        optsHtml = `<option value="${escHtml(activeCopyDoc.id)}" selected>📋 [Cópia Avulsa] ${escHtml(activeCopyDoc.code)}</option>` + optsHtml;
      }
      el.innerHTML = optsHtml;
    }
    const hasDoc = Boolean(activePranchaId && (activeCopyDoc || list.some(p => p.id === activePranchaId)));
    const renBtn = $('pvBtnRenamePrancha');
    if (renBtn) renBtn.hidden = !hasDoc || inCopy;
    const prtBtn = $('pvBtnPrintPrancha');
    if (prtBtn) prtBtn.hidden = !hasDoc || Boolean(activeCopyDoc);
    const dlBtn = $('pvBtnDownloadPrancha');
    if (dlBtn) dlBtn.hidden = !hasDoc || Boolean(activeCopyDoc);
    const repBtn = $('pvBtnReplaceRev');
    if (repBtn) repBtn.hidden = !hasDoc || inCopy;
    const delBtn = $('pvBtnDelPrancha');
    if (delBtn) delBtn.hidden = !hasDoc || inCopy;
    const chBtn = $('pvBtnChillers');
    if (chBtn) chBtn.hidden = isSupportMode() || inCopy;
    const mvBtn = $('pvBtnMoveCat');
    if (mvBtn) {
      mvBtn.hidden = !hasDoc || inCopy;
      mvBtn.textContent = isSupportMode() ? '📐 Mover p/ Pranchas' : '🔩 Mover p/ Suportes';
    }
    updateCopyBtnBadge();
  }

  function renderVistasBar(prancha) {
    const bar = $('pvVistasBar');
    if (!bar) return;
    const vistas = Array.isArray(prancha?.vistas) && prancha.vistas.length
      ? prancha.vistas
      : [{ id: 'geral', label: 'Prancha Completa', box: [0, 0, 1, 1] }];
    bar.innerHTML = `<span class="pv-vistas-lbl">Vistas / Cortes:</span>` + vistas.map(v =>
      `<button type="button" class="pv-vista-pill ${v.id === pranchaActiveVistaId ? 'on' : ''}" data-pv-vista="${escHtml(v.id)}">${escHtml(v.label)}</button>`
    ).join('');
    bar.querySelectorAll('[data-pv-vista]').forEach(btn => {
      btn.onclick = () => {
        const v = vistas.find(x => x.id === btn.dataset.pvVista);
        jumpToVista(v);
        try { btn.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' }); } catch (_) { }
      };
    });
    if (!bar.dataset.wheelBound) {
      bar.dataset.wheelBound = '1';
      bar.addEventListener('wheel', e => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && bar.scrollWidth > bar.clientWidth) {
          e.preventDefault();
          bar.scrollLeft += e.deltaY;
        }
      }, { passive: false });
    }
  }

  /* ================= Barra de Chillers (Prancha Típica 14x & Planta Geral) ================= */
  function selectChillerUnit(unitId) {
    const cfg = getChillerConfig(activeDhId);
    if (!cfg || !Array.isArray(cfg.units)) return;
    const found = cfg.units.find(u => u.id === unitId);
    if (!found) return;
    const savedZoom = pranchaZoom;
    const savedPanX = pranchaPanX;
    const savedPanY = pranchaPanY;
    const savedScrollX = window.scrollX;
    const savedScrollY = window.scrollY;
    const vpBeforeTop = $('pvViewport')?.getBoundingClientRect?.().top ?? null;

    activeChillerUnitId = found.id;
    safeLocalSet(CHILLER_ACTIVE_UNIT_KEY, found.id);
    pranchaSelectedTag = null;
    const card = $('pvTagCard');
    if (card) card.hidden = true;
    renderChillerBar();
    renderPranchaHotspots();
    renderPranchaMarkups();
    renderPranchaTagsPanel();

    // Mantém exatamente a mesma posição e zoom da vista anterior ao trocar de Chiller
    if (window.scrollX !== savedScrollX || window.scrollY !== savedScrollY) {
      window.scrollTo(savedScrollX, savedScrollY);
    }
    const vpAfterTop = $('pvViewport')?.getBoundingClientRect?.().top ?? null;
    const deltaTop = (vpBeforeTop !== null && vpAfterTop !== null) ? (vpBeforeTop - vpAfterTop) : 0;
    pranchaZoom = savedZoom;
    pranchaPanX = savedPanX;
    pranchaPanY = savedPanY + deltaTop;
    if (Math.abs(deltaTop) > 0.5) {
      applyPranchaTransform();
    } else if (isCurrentPranchaTypical() && activePranchaId && pranchaBaseW > 0 && pranchaBaseH > 0) {
      typicalChillerViewportState = {
        pranchaId: activePranchaId,
        zoom: pranchaZoom,
        panX: pranchaPanX,
        panY: pranchaPanY
      };
    }

    const curPrancha = getActiveSheetList().find(p => p.id === activePranchaId);
    const st = computeChillerUnitStats(found.id, activeDhId);
    setStatusMsg(`❄️ ${found.label} (${found.id}) · 🟢 ${st.installed}/${st.total} instalados (${st.pct}%) · 🟡 ${st.received}/${st.total} recebidos (${st.receivedPct}%) · ${curPrancha?.code || ''}`);
  }

  async function openTypicalChiller(unitId) {
    const cfg = getChillerConfig(activeDhId);
    if (!cfg || !cfg.typicalPranchaId) {
      if (typeof toast === 'function') toast('Vincule primeiro a prancha típica do Chiller pelo botão ❄️ Chillers.', true);
      openChillerConfigModal();
      return;
    }
    if (unitId) {
      activeChillerUnitId = unitId;
      safeLocalSet(CHILLER_ACTIVE_UNIT_KEY, unitId);
    }
    chillerPinEditMode = false;
    if (activePranchaId === cfg.typicalPranchaId) {
      selectChillerUnit(activeChillerUnitId);
    } else {
      await loadPrancha(cfg.typicalPranchaId);
    }
  }

  async function openGeneralChillerPlan() {
    const cfg = getChillerConfig(activeDhId);
    if (!cfg || !cfg.generalPranchaId) {
      if (typeof toast === 'function') toast('Vincule primeiro a Planta Geral dos 14 Chillers pelo botão ❄️ Chillers.', true);
      openChillerConfigModal();
      return;
    }
    chillerPinEditMode = false;
    await loadPrancha(cfg.generalPranchaId);
  }

  function autoEnsureAllChillerSpools(dhId = activeDhId, { force = false, silent = false } = {}) {
    const cfg = getChillerConfig(dhId);
    if (!cfg || !Array.isArray(cfg.units) || !cfg.units.length) return 0;
    if (typeof spoolDb === 'undefined' || !Array.isArray(spoolDb)) return 0;
    // Aguarda a base principal e o IndexedDB dos Chillers carregarem antes de cadastrar automaticamente
    if (!force && spoolDb.length === 0) return 0;
    if (!force && typeof spoolChillersIdbReady !== 'undefined' && !spoolChillersIdbReady) {
      if (typeof window.spoolWaitChillersIdb === 'function') {
        window.spoolWaitChillersIdb().then(() => {
          autoEnsureAllChillerSpools(dhId, { force: false, silent });
          renderChillerBar();
          renderChillerGeneralPins();
        });
      }
      return 0;
    }

    let baseTags = [];
    if (isCurrentPranchaTypical() && dhId === activeDhId && pranchaTags.length) {
      baseTags = Array.from(new Set(pranchaTags.map(t => t.tag)));
    } else if (Array.isArray(cfg.typicalTags) && cfg.typicalTags.length) {
      baseTags = cfg.typicalTags;
    }
    if (!baseTags.length) return 0;

    const sig = `${dhId}::${cfg.units.map(u => u.id).join(',')}::${baseTags.length}`;
    if (!force && chillerAutoEnsureGuard.has(sig)) return 0;

    const dhCode = (catalog?.dhs || []).find(d => d.id === dhId)?.dhCode || getActiveDhCode();
    const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhCode) : dhCode;
    const now = new Date().toISOString();

    const existingByNorm = new Map();
    spoolDb.forEach(it => {
      const itDh = typeof normalizeDh === 'function' ? normalizeDh(it.dh) : it.dh;
      if (itDh !== dhNorm) return;
      const n = normalizeTag(it.number);
      if (n && !existingByNorm.has(n)) existingByNorm.set(n, it);
    });

    let added = 0;
    let migrated = 0;
    let enriched = 0;
    const baseSpecByTag = new Map();
    const firstUnit = cfg.units[0];

    // 1) Aproveita dados técnicos (diâmetro, comprimento, peça, caderno) de spools já cadastrados para 1 chiller
    // e migra o cadastro base existente para o 1º Chiller (evitando duplicar 15 chillers em vez de 14)
    baseTags.forEach(baseTag => {
      const bareNorm = normalizeTag(baseTag);
      const pureBaseNorm = normalizeTag(stripTagInstanceSuffix(baseTag));
      const bareSpool = existingByNorm.get(bareNorm) || (pureBaseNorm && pureBaseNorm !== bareNorm ? existingByNorm.get(pureBaseNorm) : null);
      if (!bareSpool) return;
      baseSpecByTag.set(baseTag, {
        part: bareSpool.part || '',
        diameter: bareSpool.diameter || '',
        lengthMeters: bareSpool.lengthMeters ?? null,
        type: bareSpool.type || undefined,
        cadernoPage: bareSpool.cadernoPage || undefined
      });
      if (firstUnit) {
        const firstScoped = formatScopedChillerTag(baseTag, firstUnit.id);
        const firstNorm = normalizeTag(firstScoped);
        if (!existingByNorm.has(firstNorm)) {
          bareSpool.number = firstScoped;
          bareSpool.area = 'cag';
          bareSpool.sectorName = 'CAG';
          bareSpool.subArea = firstUnit.label;
          if (!String(bareSpool.notes || '').includes(firstUnit.id)) {
            bareSpool.notes = bareSpool.notes
              ? `${bareSpool.notes} · ${firstUnit.label} (${firstUnit.id})`
              : `${firstUnit.label} (${firstUnit.id}) · TAG típica ${baseTag} (${dhNorm})`;
          }
          bareSpool.updatedAt = now;
          existingByNorm.delete(bareNorm);
          existingByNorm.set(firstNorm, bareSpool);
          migrated++;
        }
      }
    });

    // 2) Garante que todas as TAGs típicas existam para TODOS os Chillers da configuração
    cfg.units.forEach(unit => {
      baseTags.forEach(baseTag => {
        const scoped = formatScopedChillerTag(baseTag, unit.id);
        const norm = normalizeTag(scoped);
        const spec = baseSpecByTag.get(baseTag);
        const existing = existingByNorm.get(norm);
        if (!existing) {
          const newItem = {
            id: 'sp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
            number: scoped,
            dh: dhNorm,
            area: 'cag',
            subArea: unit.label,
            status: 'not-started',
            createdAt: now,
            updatedAt: now
          };
          if (spec?.part) newItem.part = spec.part;
          if (spec?.diameter) newItem.diameter = spec.diameter;
          if (spec?.lengthMeters != null && spec?.lengthMeters !== '') newItem.lengthMeters = spec.lengthMeters;
          if (spec?.type) newItem.type = spec.type;
          if (spec?.cadernoPage) newItem.cadernoPage = spec.cadernoPage;
          spoolDb.push(newItem);
          existingByNorm.set(norm, newItem);
          added++;
        } else if (spec) {
          let touched = false;
          if (!existing.diameter && spec.diameter) { existing.diameter = spec.diameter; touched = true; }
          if ((existing.lengthMeters == null || existing.lengthMeters === '') && spec.lengthMeters != null) { existing.lengthMeters = spec.lengthMeters; touched = true; }
          if (!existing.part && spec.part) { existing.part = spec.part; touched = true; }
          if (!existing.cadernoPage && spec.cadernoPage) { existing.cadernoPage = spec.cadernoPage; touched = true; }
          if (!existing.subArea) { existing.subArea = unit.label; touched = true; }
          if (touched) { existing.updatedAt = now; enriched++; }
        }
      });
    });

    chillerAutoEnsureGuard.add(sig);

    if (added > 0 || migrated > 0 || enriched > 0) {
      if (typeof spoolSaveAll === 'function') spoolSaveAll(spoolDb, { syncDelayMs: 80 });
      if (typeof renderSpools === 'function') renderSpools();
      if (!silent && (added > 0 || migrated > 0) && typeof toast === 'function') {
        const parts = [];
        if (added > 0) parts.push(`${added} spools cadastrados`);
        if (migrated > 0) parts.push(`${migrated} aproveitados do chiller já cadastrado`);
        toast(`❄️ ${parts.join(' + ')} para os ${cfg.units.length} Chillers (${dhCode} · CAG). Aguarde o selo verde "Supabase Sincronizado".`);
      }
    }
    return added + migrated;
  }

  function importAllChillersSpools() {
    const cfg = getChillerConfig(activeDhId);
    const dhCode = getActiveDhCode();
    if (!cfg || !Array.isArray(cfg.units) || !cfg.units.length) {
      if (typeof toast === 'function') toast('Configure primeiro a Prancha Típica dos Chillers.', true);
      return;
    }
    if (isCurrentPranchaTypical() && pranchaTags.length) {
      cfg.typicalTags = Array.from(new Set(pranchaTags.map(t => t.tag)));
      cfg.updatedAt = new Date().toISOString();
      scheduleChillerConfigSync();
    }
    if (!Array.isArray(cfg.typicalTags) || !cfg.typicalTags.length) {
      if (typeof toast === 'function') toast('Abra a Prancha Típica do Chiller primeiro para ler as TAGs automaticamente.', true);
      return;
    }
    const changed = autoEnsureAllChillerSpools(activeDhId, { force: true, silent: false });
    refreshSpoolVisuals();
    if (changed === 0 && typeof toast === 'function') {
      toast(`Todos os ${cfg.units.length * cfg.typicalTags.length} spools dos ${cfg.units.length} Chillers (${dhCode}) já estão cadastrados!`);
    }
  }

  function renderChillerBar() {
    const bar = $('pvChillerBar');
    const btn = $('pvBtnChillers');
    const cfg = getChillerConfig(activeDhId);
    const isTyp = isCurrentPranchaTypical();
    const isGen = isCurrentPranchaGeneral();

    if (btn) {
      if (isSupportMode()) {
        btn.hidden = true;
      } else {
        btn.hidden = false;
        if (isTyp) {
          const u = getActiveChillerUnit();
          btn.textContent = `❄️ Típico: ${u ? u.id : '14x'}`;
          btn.classList.add('on');
        } else if (isGen) {
          btn.textContent = `❄️ Geral (${cfg?.units?.length || 14} Ch.)`;
          btn.classList.add('on');
        } else {
          btn.textContent = cfg && (cfg.typicalPranchaId || cfg.generalPranchaId) ? '❄️ Chillers (14)' : '❄️ Modo Chiller';
          btn.classList.remove('on');
        }
      }
    }

    if (!bar) return;
    if (isSupportMode() || (!isTyp && !isGen) || !cfg) {
      bar.hidden = true;
      bar.innerHTML = '';
      return;
    }

    bar.hidden = false;
    const units = cfg.units || [];
    const activeUnit = getActiveChillerUnit();
    let totAll = 0, totInst = 0, totToday = 0, totRec = 0;
    const statsByUnit = new Map();
    units.forEach(u => {
      const st = computeChillerUnitStats(u.id, activeDhId);
      statsByUnit.set(u.id, st);
      totAll += st.total;
      totInst += st.installed;
      totToday += st.installedToday;
      totRec += st.received;
    });
    const totPct = totAll ? Math.round((totInst / totAll) * 100) : 0;
    const totRecPct = totAll ? Math.round((totRec / totAll) * 100) : 0;

    const sulUnits = units.filter(u => u.side === 'Sul');
    const norteUnits = units.filter(u => u.side === 'Norte');

    const renderGroup = (label, arr) => {
      if (!arr.length) return '';
      return `
        <div class="pv-ch-grp">
          <span class="pv-ch-side-lbl">${escHtml(label)}:</span>
          ${arr.map(u => {
        const st = statsByUnit.get(u.id) || { total: 0, installed: 0, pct: 0, received: 0, receivedPct: 0, state: 'pending' };
        const isActive = isTyp && activeUnit && activeUnit.id === u.id;
        const title = `${u.label} (${u.id}) · Instalados: ${st.installed}/${st.total} (${st.pct}%) · Recebidos: ${st.received}/${st.total} (${st.receivedPct}%) · Hoje: ${st.installedToday}`;
        const pctHtml = st.total
          ? `🟡${st.receivedPct}% · 🟢${st.pct}%`
          : '—';
        return `<button type="button" class="pv-ch-pill st-${st.state} ${isActive ? 'on' : ''}" data-ch-unit="${escHtml(u.id)}" title="${escHtml(title)}">
              <span class="pv-ch-dot"></span>
              <span class="pv-ch-code">${escHtml(u.id)}</span>
              <span class="pv-ch-pct">${pctHtml}</span>
            </button>`;
      }).join('')}
        </div>
      `;
    };

    const actionsHtml = isTyp
      ? `
        ${cfg.generalPranchaId ? `<button type="button" class="pv-ch-act" id="pvChGoGeneral" title="Voltar para a Planta Geral dos ${units.length} Chillers">🗺️ Planta Geral</button>` : ''}
        <span class="pv-ch-kpi" style="background:#f0fdf4;border-color:#86efac;color:#166534;font-weight:700;" title="Todos os spools dos ${units.length} Chillers são cadastrados e mantidos automaticamente na Lista de Spools">✓ ${totAll} spools na Lista</span>
        <button type="button" class="pv-ch-act" id="pvChOpenCfg" title="Configurar pranchas Típica e Geral">⚙️</button>
      `
      : `
        ${pranchaDetectedChillers.length >= 2 ? `<button type="button" class="pv-ch-act" id="pvChDetectPdf" title="Ler automaticamente os nomes reais (ex: CH-4-4.1-1) e posições dos Chillers direto deste PDF">🔍 Ler TAGs do PDF (${pranchaDetectedChillers.length})</button>` : ''}
        <button type="button" class="pv-ch-act ${chillerPinEditMode ? 'on' : ''}" id="pvChTogglePinEdit" title="Arraste os pins dos Chillers se precisar ajustar a posição">📍 ${chillerPinEditMode ? 'Concluir Pins' : 'Mover Pins'}</button>
        <button type="button" class="pv-ch-act" id="pvChFlipSides" title="Inverter fileira Norte/Sul na planta geral">↕️ Inverter N/S</button>
        ${cfg.typicalPranchaId ? `<button type="button" class="pv-ch-act primary" id="pvChGoTypical" title="Abrir a Prancha Típica no Chiller selecionado">🧩 Abrir Típico</button>` : ''}
        <button type="button" class="pv-ch-act" id="pvChOpenCfg" title="Configurar pranchas Típica e Geral">⚙️</button>
      `;

    bar.innerHTML = `
      <div class="pv-ch-top">
        <div class="pv-ch-summary">
          <strong>${isTyp ? `❄️ ${escHtml(activeUnit?.label || 'Chiller')} (${escHtml(activeUnit?.id || '')})` : `🗺️ Planta Geral · ${units.length} Chillers`}</strong>
          <span class="pv-ch-kpi">Total ${units.length} Ch.: 🟢 Inst. <b>${totInst}/${totAll}</b> (${totPct}%) · 🟡 Receb. <b>${totRec}/${totAll}</b> (${totRecPct}%) · 🔵 Hoje: <b>${totToday}</b></span>
        </div>
        <div class="pv-ch-actions">${actionsHtml}</div>
      </div>
      <div class="pv-ch-rows">
        ${renderGroup('Sul', sulUnits)}
        ${renderGroup('Norte', norteUnits)}
      </div>
    `;

    bar.querySelectorAll('[data-ch-unit]').forEach(b => {
      b.onclick = () => {
        const uid = b.dataset.chUnit;
        if (isTyp) selectChillerUnit(uid);
        else openTypicalChiller(uid);
      };
    });
    if ($('pvChGoGeneral')) $('pvChGoGeneral').onclick = () => openGeneralChillerPlan();
    if ($('pvChGoTypical')) $('pvChGoTypical').onclick = () => openTypicalChiller(activeChillerUnitId);
    if ($('pvChImportAll')) $('pvChImportAll').onclick = () => importAllChillersSpools();
    if ($('pvChOpenCfg')) $('pvChOpenCfg').onclick = () => openChillerConfigModal();
    if ($('pvChTogglePinEdit')) {
      $('pvChTogglePinEdit').onclick = () => {
        chillerPinEditMode = !chillerPinEditMode;
        renderChillerBar();
        renderChillerGeneralPins();
        setStatusMsg(chillerPinEditMode
          ? '📍 Modo Ajuste de Pins ativo: arraste cada etiqueta de Chiller para cima do equipamento na planta e clique em "Concluir Pins".'
          : '✅ Posições dos 14 Chillers salvas! Clique em qualquer Chiller na planta para abrir e pintar seus spools.');
      };
    }
    if ($('pvChDetectPdf')) {
      $('pvChDetectPdf').onclick = () => {
        if (applyDetectedChillersFromPdf(cfg, pranchaDetectedChillers, { forcePins: true, silent: false })) {
          renderChillerBar();
          renderChillerGeneralPins();
        }
      };
    }
    if ($('pvChFlipSides')) {
      $('pvChFlipSides').onclick = () => {
        cfg.topSide = cfg.topSide === 'Norte' ? 'Sul' : 'Norte';
        if (cfg.autoDetectedTags && pranchaDetectedChillers.length >= 2) {
          applyDetectedChillersFromPdf(cfg, pranchaDetectedChillers, { forcePins: false, silent: true });
        } else if (cfg.autoDetectedTags) {
          cfg.units.forEach(u => { u.side = u.side === 'Norte' ? 'Sul' : 'Norte'; });
          cfg.updatedAt = new Date().toISOString();
          scheduleChillerConfigSync();
        } else {
          cfg.pins = buildDefaultChillerPins(cfg.units, cfg.topSide);
          cfg.updatedAt = new Date().toISOString();
          scheduleChillerConfigSync();
        }
        renderChillerBar();
        renderChillerGeneralPins();
        if (typeof toast === 'function') toast(`Fileira superior alterada para ${cfg.topSide} e inferior para ${cfg.topSide === 'Norte' ? 'Sul' : 'Norte'}.`);
      };
    }
  }

  function renderChillerGeneralPins() {
    const layer = $('pvChillerPins');
    if (!layer) return;
    if (!isCurrentPranchaGeneral()) {
      layer.innerHTML = '';
      layer.hidden = true;
      return;
    }
    const cfg = getChillerConfig(activeDhId);
    if (!cfg || !Array.isArray(cfg.units)) {
      layer.innerHTML = '';
      layer.hidden = true;
      return;
    }
    layer.hidden = false;
    layer.className = 'pv-chiller-pins' + (chillerPinEditMode ? ' is-editing' : '');

    layer.innerHTML = cfg.units.map(u => {
      const pin = cfg.pins?.[u.id] || { xPct: 0.5, yPct: 0.5 };
      const st = computeChillerUnitStats(u.id, activeDhId);
      const countTxt = st.total ? `I:${st.pct}% · R:${st.receivedPct}%` : 'Abrir típico';
      const title = `${u.label} (${u.id}) · Instalados: ${st.installed}/${st.total} (${st.pct}%) · Recebidos: ${st.received}/${st.total} (${st.receivedPct}%) · Hoje: ${st.installedToday} · Pendentes: ${st.pending}`;
      return `
        <div class="pv-chiller-pin st-${st.state} ${chillerPinEditMode ? 'is-draggable' : ''}" data-ch-pin="${escHtml(u.id)}" style="left:${(pin.xPct * 100).toFixed(3)}%;top:${(pin.yPct * 100).toFixed(3)}%;" title="${escHtml(title)}">
          <div class="pv-chpin-head">
            <span class="pv-chpin-dot"></span>
            <span class="pv-chpin-id">${escHtml(u.id)}</span>
          </div>
          <div class="pv-chpin-bar"><span style="width:${st.pct}%;"></span></div>
          <div class="pv-chpin-meta">${escHtml(countTxt)}</div>
        </div>
      `;
    }).join('');

    layer.querySelectorAll('.pv-chiller-pin').forEach(pinEl => {
      const uid = pinEl.dataset.chPin;
      if (!chillerPinEditMode) {
        pinEl.onclick = e => {
          e.stopPropagation();
          if (Date.now() - lastViewportDragEndMs < 250) return;
          openTypicalChiller(uid);
        };
      } else {
        pinEl.onpointerdown = e => {
          e.preventDefault();
          e.stopPropagation();
          pinEl.setPointerCapture?.(e.pointerId);
          pinEl.classList.add('is-dragging');
          const onMove = ev => {
            const pt = clientToPranchaPct(ev.clientX, ev.clientY);
            if (!pt) return;
            const cx = Math.max(0.02, Math.min(0.98, pt.xPct));
            const cy = Math.max(0.02, Math.min(0.98, pt.yPct));
            pinEl.style.left = (cx * 100).toFixed(3) + '%';
            pinEl.style.top = (cy * 100).toFixed(3) + '%';
            cfg.pins[uid] = { xPct: Number(cx.toFixed(4)), yPct: Number(cy.toFixed(4)) };
          };
          const onUp = () => {
            pinEl.classList.remove('is-dragging');
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            cfg.updatedAt = new Date().toISOString();
            scheduleChillerConfigSync();
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
          window.addEventListener('pointercancel', onUp);
        };
      }
    });
  }

  function openChillerConfigModal() {
    const existing = $('pvChillerModal');
    if (existing) existing.remove();
    const curPrancha = getActiveSheetList().find(p => p.id === activePranchaId);
    const cfg = getChillerConfig(activeDhId);
    const dhCode = getActiveDhCode();
    const sulCount = cfg ? cfg.units.filter(u => u.side === 'Sul').length : 7;
    const norteCount = cfg ? cfg.units.filter(u => u.side === 'Norte').length : 7;
    const isTyp = isCurrentPranchaTypical();
    const isGen = isCurrentPranchaGeneral();

    const modal = document.createElement('div');
    modal.id = 'pvChillerModal';
    modal.className = 'pv-chiller-modal-backdrop';
    modal.innerHTML = `
      <div class="pv-chiller-modal" role="dialog" aria-label="Configurar Modo Chiller">
        <div class="pv-chm-head">
          <div>
            <h3>❄️ Controle de Chillers — ${escHtml(dhCode)}</h3>
            <p>Vincule a prancha típica (com as TAGs de 1 Chiller) e a planta geral (com todos os Chillers) para controlar cada Chiller separadamente.</p>
          </div>
          <button type="button" class="pv-card-x" id="pvChmClose" aria-label="Fechar">×</button>
        </div>

        <div class="pv-chm-body">
          <div class="pv-chm-row">
            <label>Quantidade de Chillers no ${escHtml(dhCode)}:</label>
            <div class="pv-chm-counts">
              <label>Sul: <input type="number" id="pvChmSul" min="0" max="30" value="${sulCount}"></label>
              <label>Norte: <input type="number" id="pvChmNorte" min="0" max="30" value="${norteCount}"></label>
              <button type="button" class="pv-btn small" id="pvChmSaveCounts">Atualizar Qtd.</button>
            </div>
          </div>

          <div class="pv-chm-card ${isTyp ? 'is-linked' : ''}">
            <div>
              <strong>🧩 1. Prancha Típica de 1 Chiller (com as TAGs)</strong>
              <div class="pv-chm-sub">${cfg?.typicalPranchaCode ? `Vinculada: <b>${escHtml(cfg.typicalPranchaCode)}</b> (${cfg.typicalTags?.length || 0} TAGs)` : 'Nenhuma prancha típica vinculada ainda.'}</div>
            </div>
            <div class="pv-chm-btns">
              ${curPrancha ? `<button type="button" class="pv-btn small primary" id="pvChmSetTypical">${isTyp ? '✓ Esta é a Típica' : 'Usar PRANCHA ATUAL como Típica'}</button>` : ''}
              ${cfg?.typicalPranchaId ? `<button type="button" class="pv-btn small" id="pvChmUnlinkTypical">Desvincular</button>` : ''}
            </div>
          </div>

          <div class="pv-chm-card ${isGen ? 'is-linked' : ''}">
            <div>
              <strong>🗺️ 2. Planta Geral da Cobertura (14 Chillers)</strong>
              <div class="pv-chm-sub">${cfg?.generalPranchaCode ? `Vinculada: <b>${escHtml(cfg.generalPranchaCode)}</b>` : 'Nenhuma planta geral vinculada ainda.'}</div>
            </div>
            <div class="pv-chm-btns">
              ${curPrancha ? `<button type="button" class="pv-btn small primary" id="pvChmSetGeneral">${isGen ? '✓ Esta é a Geral' : 'Usar PRANCHA ATUAL como Geral'}</button>` : ''}
              ${cfg?.generalPranchaId ? `<button type="button" class="pv-btn small" id="pvChmUnlinkGeneral">Desvincular</button>` : ''}
            </div>
          </div>

        </div>
      </div>
    `;

    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.onclick = e => { if (e.target === modal) close(); };
    $('pvChmClose').onclick = close;

    if ($('pvChmSaveCounts')) {
      $('pvChmSaveCounts').onclick = () => {
        const s = Math.max(0, Math.min(30, parseInt($('pvChmSul').value, 10) || 0));
        const n = Math.max(0, Math.min(30, parseInt($('pvChmNorte').value, 10) || 0));
        if (s + n === 0) {
          if (typeof toast === 'function') toast('Informe pelo menos 1 Chiller.', true);
          return;
        }
        const c = ensureChillerConfig(activeDhId);
        c.units = buildDefaultChillerUnits(s, n);
        const defPins = buildDefaultChillerPins(c.units, c.topSide || 'Norte');
        c.units.forEach(u => {
          if (!c.pins[u.id]) c.pins[u.id] = defPins[u.id];
        });
        c.updatedAt = new Date().toISOString();
        scheduleChillerConfigSync();
        renderChillerBar();
        renderChillerGeneralPins();
        if (typeof toast === 'function') toast(`Configurado para ${s + n} Chillers (${s} Sul + ${n} Norte).`);
        openChillerConfigModal();
      };
    }

    if ($('pvChmSetTypical') && curPrancha) {
      $('pvChmSetTypical').onclick = () => {
        const s = Math.max(0, Math.min(30, parseInt($('pvChmSul').value, 10) || 7));
        const n = Math.max(0, Math.min(30, parseInt($('pvChmNorte').value, 10) || 7));
        const c = ensureChillerConfig(activeDhId);
        if (c.units.length !== s + n) {
          c.units = buildDefaultChillerUnits(s, n);
          c.pins = buildDefaultChillerPins(c.units, c.topSide || 'Norte');
        }
        c.typicalPranchaId = curPrancha.id;
        c.typicalPranchaCode = curPrancha.code || curPrancha.area || curPrancha.id;
        if (pranchaTags.length) {
          c.typicalTags = Array.from(new Set(pranchaTags.map(t => t.tag)));
        }
        if (c.generalPranchaId === curPrancha.id) {
          c.generalPranchaId = null;
          c.generalPranchaCode = '';
        }
        c.updatedAt = new Date().toISOString();
        scheduleChillerConfigSync();
        autoEnsureAllChillerSpools(activeDhId, { silent: false });
        close();
        renderChillerBar();
        renderChillerGeneralPins();
        refreshSpoolVisuals();
        if (typeof toast === 'function') toast(`🧩 "${c.typicalPranchaCode}" definida como Prancha Típica (${c.units.length} Chillers)!`);
      };
    }

    if ($('pvChmUnlinkTypical')) {
      $('pvChmUnlinkTypical').onclick = () => {
        const c = getChillerConfig(activeDhId);
        if (!c) return;
        c.typicalPranchaId = null;
        c.typicalPranchaCode = '';
        c.updatedAt = new Date().toISOString();
        scheduleChillerConfigSync();
        close();
        renderChillerBar();
        refreshSpoolVisuals();
        if (typeof toast === 'function') toast('Prancha Típica desvinculada.');
      };
    }

    if ($('pvChmSetGeneral') && curPrancha) {
      $('pvChmSetGeneral').onclick = () => {
        const s = Math.max(0, Math.min(30, parseInt($('pvChmSul').value, 10) || 7));
        const n = Math.max(0, Math.min(30, parseInt($('pvChmNorte').value, 10) || 7));
        const c = ensureChillerConfig(activeDhId);
        if (c.units.length !== s + n) {
          c.units = buildDefaultChillerUnits(s, n);
          c.pins = buildDefaultChillerPins(c.units, c.topSide || 'Norte');
        }
        c.generalPranchaId = curPrancha.id;
        c.generalPranchaCode = curPrancha.code || curPrancha.area || curPrancha.id;
        if (c.typicalPranchaId === curPrancha.id) {
          c.typicalPranchaId = null;
          c.typicalPranchaCode = '';
        }
        const detected = pranchaDetectedChillers.length >= 2
          ? applyDetectedChillersFromPdf(c, pranchaDetectedChillers, { forcePins: true, silent: true })
          : false;
        c.updatedAt = new Date().toISOString();
        scheduleChillerConfigSync();
        close();
        renderChillerBar();
        renderChillerGeneralPins();
        if (typeof toast === 'function') {
          toast(detected
            ? `🗺️ "${c.generalPranchaCode}" definida como Planta Geral com ${c.units.length} Chillers detectados automaticamente (${c.units[0]?.id} …)!`
            : `🗺️ "${c.generalPranchaCode}" definida como Planta Geral! Use "📍 Mover Pins" para alinhar cada Chiller.`);
        }
      };
    }

    if ($('pvChmUnlinkGeneral')) {
      $('pvChmUnlinkGeneral').onclick = () => {
        const c = getChillerConfig(activeDhId);
        if (!c) return;
        c.generalPranchaId = null;
        c.generalPranchaCode = '';
        chillerPinEditMode = false;
        c.updatedAt = new Date().toISOString();
        scheduleChillerConfigSync();
        close();
        renderChillerBar();
        renderChillerGeneralPins();
        if (typeof toast === 'function') toast('Planta Geral desvinculada.');
      };
    }

    if ($('pvChmBatchImport')) {
      $('pvChmBatchImport').onclick = () => {
        close();
        importAllChillersSpools();
      };
    }
  }

  function renderPranchaTagsPanel() {
    const listEl = $('pvTagsList');
    const kpiEl = $('pvTagsKpi');
    if (!listEl) return;

    // Lista única de TAGs desta prancha ordenadas numericamente
    const uniqueMap = new Map();
    pranchaTags.forEach(t => { if (!uniqueMap.has(t.tag)) uniqueMap.set(t.tag, t); });
    const uniqueTags = Array.from(uniqueMap.keys()).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));

    let installed = 0, installedToday = 0, received = 0, pending = 0, unreg = 0;
    const enriched = uniqueTags.map(tag => {
      const sp = findSpoolByTag(tag);
      const stKey = getVisualStatusKey(sp);
      if (stKey === 'installed-today') { installed++; installedToday++; }
      else if (stKey === 'installed') installed++;
      else if (stKey === 'received') received++;
      else if (stKey === 'unregistered') unreg++;
      else pending++;
      return { tag, sp, stKey };
    });

    if (kpiEl) {
      const pct = uniqueTags.length ? Math.round((installed / uniqueTags.length) * 100) : 0;
      const recPct = uniqueTags.length ? Math.round((received / uniqueTags.length) * 100) : 0;
      let typeSummaryHtml = '';
      if (isSupportMode() && pranchaTags.length) {
        const byType = new Map();
        pranchaTags.forEach(t => {
          const bt = t.baseTag || String(t.tag).replace(/\s*#\d+$/, '');
          byType.set(bt, (byType.get(bt) || 0) + 1);
        });
        const chips = Array.from(byType.entries())
          .sort((a, b) => a[0].localeCompare(b[0], 'pt-BR', { numeric: true }))
          .map(([bt, cnt]) => `<button type="button" class="pv-sup-chip ${pranchaTagSearch.toUpperCase() === bt ? 'on' : ''}" data-sup-type="${escHtml(bt)}" title="Filtrar por ${escHtml(bt)}">${escHtml(bt)} <b>(${cnt})</b></button>`)
          .join('');
        typeSummaryHtml = `<div class="pv-sup-summary" style="grid-column:1/-1;">${chips}</div>`;
      }
      kpiEl.innerHTML = `
        <div class="pv-kpi-box"><span>${isSupportMode() ? 'Suportes' : 'TAGs'}</span><strong>${uniqueTags.length}</strong></div>
        <div class="pv-kpi-box today"><span>Hoje 🔵</span><strong>${installedToday}</strong></div>
        <div class="pv-kpi-box ok"><span>Inst. 🟢</span><strong>${installed} (${pct}%)</strong></div>
        <div class="pv-kpi-box warn"><span>Receb. 🟡</span><strong>${received} (${recPct}%)</strong></div>
        ${typeSummaryHtml}
      `;
      kpiEl.querySelectorAll('[data-sup-type]').forEach(btn => {
        btn.onclick = () => {
          const bt = btn.dataset.supType;
          pranchaTagSearch = (pranchaTagSearch.toUpperCase() === bt) ? '' : bt;
          if ($('pvTagSearch')) $('pvTagSearch').value = pranchaTagSearch;
          renderPranchaTagsPanel();
        };
      });
    }

    const term = pranchaTagSearch.trim().toLowerCase();
    const filtered = enriched.filter(row => {
      if (!matchesStatusFilter(row.stKey)) return false;
      if (!tagMatchesKindFilter(row.tag)) return false;
      if (term && !row.tag.toLowerCase().includes(term)) return false;
      return true;
    });

    const filterCountEl = $('pvFilterCount');
    const hasFilter = pranchaStatusFilter !== 'all' || pranchaKindFilter !== 'all' || !!term;
    if (filterCountEl) {
      const filtPct = uniqueTags.length ? Math.round((filtered.length / uniqueTags.length) * 100) : 0;
      const pendTotal = pending + unreg;
      filterCountEl.classList.toggle('is-filtered', hasFilter);
      if (hasFilter) {
        filterCountEl.innerHTML = `<span>Mostrando <strong>${filtered.length}</strong> de ${uniqueTags.length} (${filtPct}%)</span><button type="button" class="pv-filter-clear" id="pvBtnClearFilter" title="Limpar filtros ativos">✕ Limpar</button>`;
        const clrBtn = $('pvBtnClearFilter');
        if (clrBtn) {
          clrBtn.onclick = () => {
            pranchaStatusFilter = 'all';
            pranchaKindFilter = 'all';
            pranchaTagSearch = '';
            if ($('pvStatusFilter')) $('pvStatusFilter').value = 'all';
            if ($('pvKindFilter')) $('pvKindFilter').value = 'all';
            if ($('pvTagSearch')) $('pvTagSearch').value = '';
            renderPranchaHotspots();
            renderPranchaMarkups();
            renderPranchaTagsPanel();
          };
        }
      } else {
        filterCountEl.innerHTML = `<span>Exibindo <strong>${filtered.length}</strong> ${isSupportMode() ? 'suportes' : 'TAGs'} · <strong>${pendTotal}</strong> pendentes</span>`;
      }
    }
    const expBtn = $('pvBtnExportStatus');
    if (expBtn) {
      expBtn.textContent = hasFilter ? `📊 Baixar Excel (${filtered.length})` : '📊 Baixar Excel';
      expBtn.title = hasFilter
        ? `Baixar planilha Excel (.xlsx) com os ${filtered.length} itens filtrados desta prancha`
        : 'Baixar planilha Excel (.xlsx) com os status desta prancha (respeitando filtros ativos)';
    }

    const curPrancha = getPranchasList().find(p => p.id === activePranchaId);
    const areaName = curPrancha ? `${curPrancha.pavimento} · ${curPrancha.area}` : '';

    if (!filtered.length) {
      listEl.innerHTML = `<p class="pv-empty-note">${uniqueTags.length ? 'Nenhuma TAG encontrada com esse filtro.' : 'Nenhuma TAG de 4 dígitos detectada nesta folha.'}</p>`;
      return;
    }

    listEl.innerHTML = filtered.map(row => {
      const st = STATUS_META[row.stKey] || STATUS_META['not-started'];
      const isActive = pranchaSelectedTag === row.tag;
      return `
        <div class="pv-tag-row ${isActive ? 'is-active' : ''}" data-tag="${escHtml(row.tag)}">
          <button type="button" class="pv-tag-row-main" data-act="focus">
            <span class="pv-dot" style="background:${st.css}"></span>
            <strong>TAG ${escHtml(row.tag)}</strong>
            <small>${st.label}</small>
          </button>
          <div class="pv-tag-row-btns">
            <button type="button" class="pv-ic-btn ${row.stKey === 'installed' ? 'on-green' : ''}" data-act="installed" title="Marcar Instalado">🟢</button>
            <button type="button" class="pv-ic-btn ${row.stKey === 'received' ? 'on-amber' : ''}" data-act="received" title="Marcar Recebido">🟡</button>
            <button type="button" class="pv-ic-btn" data-act="caderno" title="Abrir ficha no Caderno">📑</button>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('.pv-tag-row').forEach(r => {
      const tag = r.dataset.tag;
      r.querySelector('[data-act="focus"]').onclick = () => focusTagOnPrancha(tag);
      r.querySelector('[data-act="installed"]').onclick = () => {
        const sp = findSpoolByTag(tag);
        applyStatusToTag(tag, sp?.status === 'installed' ? 'not-started' : 'installed', areaName);
      };
      r.querySelector('[data-act="received"]').onclick = () => {
        const sp = findSpoolByTag(tag);
        applyStatusToTag(tag, sp?.status === 'received' ? 'not-started' : 'received', areaName);
      };
      r.querySelector('[data-act="caderno"]').onclick = () => {
        const cad = findCadernoForTag(tag);
        if (cad) openCadernoAtTag(cad.id, tag);
      };
    });
  }

  function importAllPranchaTagsToSpools() {
    const curPrancha = getActiveSheetList().find(p => p.id === activePranchaId);
    const dhCode = getActiveDhCode();
    const isSup = isSupportMode();
    const areaName = curPrancha
      ? `${curPrancha.pavimento} · ${curPrancha.code || curPrancha.area}`
      : (isSup ? 'Projeto de Suportes' : 'Projeto Hidráulico');
    const uniqueTags = Array.from(new Set(pranchaTags.map(t => t.tag)));
    if (!uniqueTags.length) {
      if (typeof toast === 'function') toast('Nenhuma TAG detectada nesta prancha para importar.', true);
      return;
    }
    let added = 0;
    const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhCode) : dhCode;
    const now = new Date().toISOString();

    if (isSup) {
      if (typeof spoolSupportDb === 'undefined' || !Array.isArray(spoolSupportDb)) return;
      const supLoc = typeof window.spoolClassifySupportLocation === 'function'
        ? window.spoolClassifySupportLocation(curPrancha?.area || '', curPrancha?.code || '', areaName)
        : resolveUniversalSector(areaName, curPrancha);
      for (const tag of uniqueTags) {
        if (!findSpoolByTag(tag, dhCode)) {
          const baseType = String(tag).replace(/\s*#\d+$/, '');
          spoolSupportDb.push({
            id: 'support-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
            kind: 'support',
            number: String(tag).trim(),
            dh: dhNorm,
            area: supLoc.area,
            sectorName: supLoc.sectorName,
            subArea: supLoc.subArea || areaName,
            supportType: 'fixed',
            status: 'not-started',
            notes: `Tipo ${baseType} · Prancha ${curPrancha?.code || ''}`,
            createdAt: now,
            updatedAt: now
          });
          added++;
        }
      }
      if (added > 0 && typeof spoolSaveAuxiliary === 'function') spoolSaveAuxiliary();
      if (typeof renderSpools === 'function') renderSpools();
    } else {
      for (const tag of uniqueTags) {
        if (!findSpoolByTag(tag, dhCode)) {
          ensureSpoolForTag(tag, areaName, dhCode, { skipSave: true });
          added++;
        }
      }
      if (added > 0 && typeof spoolSaveAll === 'function') spoolSaveAll(spoolDb);
      if (typeof renderSpools === 'function') renderSpools();
    }
    refreshSpoolVisuals();
    if (typeof toast === 'function') {
      const dest = isSup ? 'Lista de Suportes' : 'Controle de Spools';
      const activeUnit = !isSup ? getActiveChillerUnit() : null;
      const scopeTxt = activeUnit ? ` (${activeUnit.label})` : '';
      toast(added > 0 ? `${added} ${isSup ? 'suportes' : 'TAGs'} do ${dhCode}${scopeTxt} cadastrados na ${dest}!` : `Todos os ${uniqueTags.length} itens desta prancha${scopeTxt} já estavam cadastrados.`);
    }
  }

  async function exportPranchaStatusExcel() {
    const uniqueMap = new Map();
    pranchaTags.forEach(t => { if (!uniqueMap.has(t.tag)) uniqueMap.set(t.tag, t); });
    const uniqueTags = Array.from(uniqueMap.keys()).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));

    if (!uniqueTags.length) {
      if (typeof toast === 'function') toast('Nenhuma TAG detectada nesta prancha para exportar.', true);
      return;
    }

    const isSup = isSupportMode();
    const curPrancha = getActiveSheetList().find(p => p.id === activePranchaId) || getPranchasList().find(p => p.id === activePranchaId);
    const dhCode = getActiveDhCode();
    const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhCode) : dhCode;
    const pranchaCode = curPrancha ? (curPrancha.code || curPrancha.area || curPrancha.id || 'Prancha') : 'Prancha';
    const areaName = curPrancha ? [curPrancha.pavimento, curPrancha.area].filter(Boolean).join(' · ') : '';
    const copy = typeof getActiveCopy === 'function' ? getActiveCopy() : null;

    const term = pranchaTagSearch.trim().toLowerCase();
    const allEnriched = uniqueTags.map(tag => {
      const tagObj = uniqueMap.get(tag);
      const sp = findSpoolByTag(tag);
      const stKey = getVisualStatusKey(sp);
      const stMeta = STATUS_META[stKey] || STATUS_META['not-started'];
      const baseType = isSup
        ? (tagObj?.baseTag || String(tag).replace(/\s*#\d+$/, ''))
        : (sp?.type === 'valve' ? 'Válvula de Ponta' : (sp?.type === 'branch' ? 'Derivação (Ramal)' : (sp?.type === 'straight' ? 'Trecho Reto' : 'Spool / TAG')));
      return { tag, tagObj, sp, stKey, stMeta, baseType };
    });

    const filtered = allEnriched.filter(row => {
      if (!matchesStatusFilter(row.stKey)) return false;
      if (!tagMatchesKindFilter(row.tag)) return false;
      if (term && !row.tag.toLowerCase().includes(term)) return false;
      return true;
    });

    if (!filtered.length) {
      if (typeof toast === 'function') toast('Nenhum item corresponde aos filtros ativos para baixar.', true);
      return;
    }

    const fmtDateBr = (val) => {
      if (!val) return '';
      const ymd = typeof extractDateYmd === 'function' ? extractDateYmd(val) : '';
      if (ymd && /^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
        const [y, m, d] = ymd.split('-');
        return `${d}/${m}/${y}`;
      }
      return String(val);
    };

    const hasActiveFilter = pranchaStatusFilter !== 'all' || pranchaKindFilter !== 'all' || !!term;
    const filterParts = [];
    if (pranchaStatusFilter !== 'all') {
      const sel = $('pvStatusFilter');
      const lbl = sel && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex].text.trim() : pranchaStatusFilter;
      filterParts.push(`Status: ${lbl}`);
    }
    if (pranchaKindFilter !== 'all') {
      const sel = $('pvKindFilter');
      const lbl = sel && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex].text.trim() : pranchaKindFilter;
      filterParts.push(`Tipo: ${lbl}`);
    }
    if (term) filterParts.push(`Busca: "${pranchaTagSearch.trim()}"`);
    const filterDesc = filterParts.length ? filterParts.join(' | ') : 'Nenhum (todos os itens da prancha)';

    const counts = {
      'installed-today': 0,
      installed: 0,
      received: 0,
      'not-started': 0,
      rejected: 0,
      returned: 0,
      unregistered: 0
    };
    const bySupType = new Map();

    filtered.forEach(row => {
      if (row.stKey === 'installed-today') counts['installed-today']++;
      else if (row.stKey === 'installed') counts.installed++;
      else if (row.stKey === 'received' || row.stKey === 'received-today' || row.stKey === 'received-partial') counts.received++;
      else if (row.stKey === 'rejected') counts.rejected++;
      else if (row.stKey === 'returned') counts.returned++;
      else if (row.stKey === 'unregistered') counts.unregistered++;
      else counts['not-started']++;

      if (isSup) {
        const cur = bySupType.get(row.baseType) || { total: 0, installed: 0, received: 0, pending: 0, other: 0 };
        cur.total++;
        if (row.stKey === 'installed' || row.stKey === 'installed-today') cur.installed++;
        else if (row.stKey === 'received' || row.stKey === 'received-today' || row.stKey === 'received-partial') cur.received++;
        else if (row.stKey === 'not-started' || row.stKey === 'unregistered') cur.pending++;
        else cur.other++;
        bySupType.set(row.baseType, cur);
      }
    });

    const totalExported = filtered.length;
    const totalInstalled = counts['installed-today'] + counts.installed;
    const pctOf = (n) => totalExported ? `${Math.round((n / totalExported) * 100)}%` : '0%';

    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const generatedAt = now.toLocaleString('pt-BR');
    const cleanSlug = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'Prancha';
    const kindSlug = isSup ? 'Suportes' : 'Spools';
    const filterSlug = hasActiveFilter ? '_Filtrado' : '';
    const filename = `Status_${kindSlug}_${cleanSlug(dhNorm)}_${cleanSlug(pranchaCode)}${filterSlug}_${todayIso}.xlsx`;

    const buildObs = (sp) => {
      if (!sp) return '';
      const parts = [];
      if (sp.status === 'rejected' && sp.rejectedReason) parts.push(`[REPROVADO: ${sp.rejectedReason}]`);
      if (sp.status === 'returned' && sp.returnedReason) parts.push(`[DEVOLVIDO: ${sp.returnedReason}]`);
      if (sp.notes) parts.push(sp.notes);
      return parts.join(' ').trim();
    };

    const detailHeader = isSup
      ? ['TAG Suporte', 'Tipo', 'Status', 'Data Hall', 'Prancha', 'Pavimento / Área', 'Setor', 'Data Recebimento', 'Data Instalação', 'Responsável', 'Observações']
      : ['TAG / Spool', 'Status', 'Data Hall', 'Prancha', 'Pavimento / Área', 'Setor', 'Classificação', 'Diâmetro', 'Comprimento (m)', 'Data Recebimento', 'Data Instalação', 'Responsável', 'Observações'];

    const detailRows = filtered.map(row => {
      const sp = row.sp;
      const sectorTxt = sp
        ? (typeof spoolSectorDisplayName === 'function' ? spoolSectorDisplayName(sp) : (sp.sectorName || sp.area || ''))
        : (curPrancha?.area || '');
      const recDate = fmtDateBr(sp?.receivedDate || (sp?.status === 'received' ? (sp?.receivedAt || sp?.updatedAt) : ''));
      const instDate = fmtDateBr(sp?.installedDate || (sp?.status === 'installed' ? (sp?.installedAt || sp?.updatedAt) : ''));
      const resp = sp ? (sp.installedBy || sp.receivedBy || sp.rejectedBy || sp.returnedBy || '') : '';
      const obs = buildObs(sp);

      if (isSup) {
        return {
          stKey: row.stKey,
          cells: [row.tag, row.baseType, row.stMeta.label, sp?.dh || dhNorm, pranchaCode, areaName, sectorTxt, recDate, instDate, resp, obs]
        };
      }
      const lenVal = sp && typeof spoolLengthMeters === 'function' ? (spoolLengthMeters(sp) ?? '') : (sp?.lengthMeters ?? '');
      return {
        stKey: row.stKey,
        cells: [row.tag, row.stMeta.label, sp?.dh || dhNorm, pranchaCode, areaName, sectorTxt, row.baseType, sp?.diameter || '', lenVal, recDate, instDate, resp, obs]
      };
    });

    const summaryRows = [
      ['Instalado Hoje', counts['installed-today'], pctOf(counts['installed-today'])],
      ['Instalado (Anterior)', counts.installed, pctOf(counts.installed)],
      ['Total Instalado', totalInstalled, pctOf(totalInstalled)],
      ['Recebido', counts.received, pctOf(counts.received)],
      ['Pendente', counts['not-started'], pctOf(counts['not-started'])],
      ['Reprovado', counts.rejected, pctOf(counts.rejected)],
      ['Devolvido', counts.returned, pctOf(counts.returned)],
      ['Sem Cadastro', counts.unregistered, pctOf(counts.unregistered)],
      ['TOTAL EXPORTADO', totalExported, '100%']
    ];

    try {
      if (!window.ExcelJS && typeof ensureSpoolExcelLibrary === 'function') {
        await ensureSpoolExcelLibrary();
      }
    } catch (_) { }

    if (window.ExcelJS) {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Heating Cooling';
      wb.created = now;

      const thinBorder = {
        top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
        left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
        bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } },
        right: { style: 'thin', color: { argb: 'FFD1D5DB' } }
      };

      const STATUS_EXCEL_STYLE = {
        'installed-today': { fill: 'FFDBEAFE', font: 'FF1D4ED8' },
        installed: { fill: 'FFDCFCE7', font: 'FF15803D' },
        received: { fill: 'FFFEF3C7', font: 'FFB45309' },
        'received-today': { fill: 'FFFFEDD5', font: 'FFC2410C' },
        'received-partial': { fill: 'FFFEF3C7', font: 'FFB45309' },
        rejected: { fill: 'FFFEE2E2', font: 'FFB91C1C' },
        returned: { fill: 'FFFFEDD5', font: 'FFC2410C' },
        'not-started': { fill: 'FFF1F5F9', font: 'FF475569' },
        unregistered: { fill: 'FFF8FAFC', font: 'FF64748B' }
      };

      // Aba 1: Resumo
      const wsSum = wb.addWorksheet('Resumo');
      wsSum.mergeCells('A1:F1');
      const titleCell = wsSum.getCell('A1');
      titleCell.value = `RELATÓRIO DE STATUS — ${isSup ? 'SUPORTES DA PRANCHA' : 'SPOOLS / TAGs DA PRANCHA'}`;
      titleCell.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
      titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      wsSum.getRow(1).height = 28;

      const metaPairs = [
        ['Data Hall (DH)', dhNorm],
        ['Prancha', pranchaCode],
        ['Pavimento / Área', areaName || '-'],
        ['Origem', copy ? `Cópia Isolada (${copy.name || 'Sem nome'})` : 'Projeto Oficial'],
        ['Filtros Aplicados', filterDesc],
        ['Itens na Prancha (Total / Exportado)', `${uniqueTags.length} total / ${totalExported} exportado(s)`],
        ['Gerado em', generatedAt]
      ];
      metaPairs.forEach(([k, v], idx) => {
        const r = wsSum.getRow(idx + 3);
        r.getCell(1).value = k;
        r.getCell(1).font = { bold: true, size: 10, color: { argb: 'FF334155' } };
        r.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        wsSum.mergeCells(idx + 3, 2, idx + 3, 6);
        r.getCell(2).value = v;
        r.getCell(2).font = { size: 10, color: { argb: 'FF0F172A' } };
        for (let c = 1; c <= 6; c++) r.getCell(c).border = thinBorder;
        r.height = 20;
      });

      const kpiStart = metaPairs.length + 5;
      const kpiHead = wsSum.getRow(kpiStart);
      ['Status', 'Quantidade', '% do Exportado'].forEach((h, i) => {
        const cell = kpiHead.getCell(i + 1);
        cell.value = h;
        cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
        cell.alignment = { vertical: 'middle', horizontal: i === 0 ? 'left' : 'center' };
        cell.border = thinBorder;
      });
      kpiHead.height = 22;

      summaryRows.forEach((sr, i) => {
        const r = wsSum.getRow(kpiStart + 1 + i);
        const isTotal = sr[0] === 'TOTAL EXPORTADO' || sr[0] === 'Total Instalado';
        sr.forEach((val, ci) => {
          const cell = r.getCell(ci + 1);
          cell.value = val;
          cell.font = { bold: isTotal, size: 10, color: { argb: 'FF0F172A' } };
          if (sr[0] === 'TOTAL EXPORTADO') {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
          } else if (sr[0] === 'Total Instalado') {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
          }
          cell.alignment = { vertical: 'middle', horizontal: ci === 0 ? 'left' : 'center' };
          cell.border = thinBorder;
        });
        r.height = 20;
      });

      if (isSup && bySupType.size) {
        const supStart = kpiStart + summaryRows.length + 3;
        const supHead = wsSum.getRow(supStart);
        ['Tipo de Suporte', 'Total', 'Instalado', 'Recebido', 'Pendente', '% Instalado'].forEach((h, i) => {
          const cell = supHead.getCell(i + 1);
          cell.value = h;
          cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
          cell.alignment = { vertical: 'middle', horizontal: i === 0 ? 'left' : 'center' };
          cell.border = thinBorder;
        });
        supHead.height = 22;

        Array.from(bySupType.entries())
          .sort((a, b) => a[0].localeCompare(b[0], 'pt-BR', { numeric: true }))
          .forEach(([typeCode, st], idx) => {
            const r = wsSum.getRow(supStart + 1 + idx);
            const pctInst = st.total ? `${Math.round((st.installed / st.total) * 100)}%` : '0%';
            [typeCode, st.total, st.installed, st.received, st.pending, pctInst].forEach((val, ci) => {
              const cell = r.getCell(ci + 1);
              cell.value = val;
              cell.font = { bold: ci === 0, size: 10, color: { argb: 'FF0F172A' } };
              cell.alignment = { vertical: 'middle', horizontal: ci === 0 ? 'left' : 'center' };
              cell.border = thinBorder;
            });
            r.height = 19;
          });
      }

      wsSum.columns = [
        { width: 32 }, { width: 15 }, { width: 16 }, { width: 14 }, { width: 14 }, { width: 15 }
      ];

      // Aba 2: Status Detalhado
      const wsDet = wb.addWorksheet('Status_Detalhado');
      const hRow = wsDet.addRow(detailHeader);
      hRow.height = 24;
      hRow.eachCell(cell => {
        cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.border = thinBorder;
      });

      const statusColIdx = isSup ? 3 : 2;
      detailRows.forEach(item => {
        const r = wsDet.addRow(item.cells);
        r.height = 20;
        const stStyle = STATUS_EXCEL_STYLE[item.stKey] || STATUS_EXCEL_STYLE['not-started'];
        r.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          cell.font = { size: 10, color: { argb: 'FF0F172A' } };
          cell.border = thinBorder;
          cell.alignment = {
            vertical: 'middle',
            horizontal: colNumber === statusColIdx ? 'center' : 'left'
          };
          if (colNumber === 1) cell.font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };
          if (colNumber === statusColIdx) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: stStyle.fill } };
            cell.font = { bold: true, size: 10, color: { argb: stStyle.font } };
          }
        });
      });

      wsDet.views = [{ state: 'frozen', ySplit: 1 }];
      wsDet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: detailRows.length + 1, column: detailHeader.length }
      };
      wsDet.columns = isSup
        ? [
          { width: 18 }, { width: 14 }, { width: 17 }, { width: 12 }, { width: 22 },
          { width: 26 }, { width: 22 }, { width: 17 }, { width: 17 }, { width: 20 }, { width: 34 }
        ]
        : [
          { width: 18 }, { width: 17 }, { width: 12 }, { width: 22 }, { width: 26 },
          { width: 22 }, { width: 20 }, { width: 13 }, { width: 16 }, { width: 17 },
          { width: 17 }, { width: 20 }, { width: 34 }
        ];

      if (typeof downloadExcelJsWorkbook === 'function') {
        await downloadExcelJsWorkbook(wb, filename);
      } else {
        const buffer = await wb.xlsx.writeBuffer();
        const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      if (typeof toast === 'function') {
        toast(`📊 Planilha baixada (${totalExported} ${isSup ? 'suporte(s)' : 'spool(s)'})!`);
      }
      return;
    }

    if (!window.XLSX) {
      if (typeof toast === 'function') toast('Biblioteca Excel não carregada. Tente recarregar a página.', true);
      return;
    }
    const wb = XLSX.utils.book_new();
    const sumAoa = [
      [`RELATÓRIO DE STATUS — ${isSup ? 'SUPORTES DA PRANCHA' : 'SPOOLS / TAGs DA PRANCHA'}`],
      ['Data Hall', dhNorm],
      ['Prancha', pranchaCode],
      ['Pavimento / Área', areaName || '-'],
      ['Filtros', filterDesc],
      ['Gerado em', generatedAt],
      [],
      ['Status', 'Quantidade', '% do Exportado'],
      ...summaryRows
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sumAoa), 'Resumo');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([detailHeader, ...detailRows.map(r => r.cells)]), 'Status_Detalhado');
    XLSX.writeFile(wb, filename);
    if (typeof toast === 'function') {
      toast(`📊 Planilha baixada (${totalExported} ${isSup ? 'suporte(s)' : 'spool(s)'})!`);
    }
  }

  async function importAllCadernoSupports() {
    if (!cadernoPdfDoc || !isSupportCadernoMode()) return;
    if (typeof spoolSupportDb === 'undefined' || !Array.isArray(spoolSupportDb)) return;
    const cad = getCadernosList().find(c => c.id === activeCadernoId);
    const dhCode = getActiveDhCode();
    const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhCode) : dhCode;
    const fallbackArea = cad ? `${cad.pavimento} · ${cad.area || cad.code}` : 'Caderno de Suportes';

    setBusy(`Lendo suportes e quantidades em ${cadernoPdfDoc.numPages} páginas…`);
    // code -> { page, rows: [{ ambiente, qty }], totalQty }
    const foundTypes = new Map();
    const addRow = (code, ambiente, qty, page) => {
      if (!code || qty < 1 || qty > 300) return;
      const entry = foundTypes.get(code) || { page, rows: [], totalQty: 0 };
      const ambClean = String(ambiente || '').replace(/\s+/g, ' ').trim();
      const dup = entry.rows.find(r => r.ambiente === ambClean && r.qty === qty);
      if (!dup) {
        entry.rows.push({ ambiente: ambClean, qty });
        entry.totalQty += qty;
      }
      foundTypes.set(code, entry);
    };

    try {
      for (let p = 1; p <= cadernoPdfDoc.numPages; p++) {
        const page = await cadernoPdfDoc.getPage(p);
        const tc = await page.getTextContent();
        const items = tc.items || [];
        const fullText = items.map(i => i.str).join(' ');

        // 1) Agrupa itens por linha visual (Y) para ler a tabela SETOR | AMBIENTE | TAG | QTDE.
        const rowMap = new Map();
        for (const it of items) {
          const s = (it.str || '').trim();
          if (!s) continue;
          const yKey = Math.round((it.transform?.[5] || 0) / 4);
          if (!rowMap.has(yKey)) rowMap.set(yKey, []);
          rowMap.get(yKey).push({ x: it.transform?.[4] || 0, s });
        }
        const visualRows = Array.from(rowMap.entries())
          .sort((a, b) => b[0] - a[0])
          .map(([, cols]) => cols.sort((a, b) => a.x - b.x).map(c => c.s).join(' '));

        let pageMatchedTable = false;
        for (const line of visualRows) {
          // Ex.: "SETOR 04 11 - FAN WALL 04A ST-0011 14"
          const rm = line.match(/SETOR\s*\d+\s+(.+?)\s+((?:ST|SUP|SM|SF|SG|SA|SH|SP)-?\d{2,5}[A-Z]?)\s+(\d{1,3})\b/i);
          if (rm) {
            const amb = rm[1].trim();
            const code = normalizeSupportCode(rm[2]);
            const qty = parseInt(rm[3], 10);
            if (qty > 0 && qty <= 300) {
              addRow(code, amb, qty, p);
              pageMatchedTable = true;
            }
          }
        }

        // 2) Fallback no texto linear (caso célula de quantidade tenha leve deslocamento vertical)
        if (!pageMatchedTable) {
          const tableRe = /SETOR\s*\d+\s+([^|]{2,60}?)\s+((?:ST|SUP|SM|SF|SG|SA|SH|SP)-?\d{2,5}[A-Z]?)\s+(\d{1,3})\b/gi;
          let tm;
          while ((tm = tableRe.exec(fullText)) !== null) {
            const amb = tm[1].replace(/\b(AMBIENTE|TAG|QTDE\.?)\b/gi, '').trim();
            const code = normalizeSupportCode(tm[2]);
            const qty = parseInt(tm[3], 10);
            if (qty > 0 && qty <= 300) {
              addRow(code, amb, qty, p);
              pageMatchedTable = true;
            }
          }
        }

        // 3) Fallback genérico (fichas sem tabela SETOR/AMBIENTE)
        if (!pageMatchedTable) {
          const matches = Array.from(new Set((fullText.match(SUPPORT_TAG_RE) || []).map(normalizeSupportCode)));
          if (!matches.length) continue;
          let qty = 1;
          if (matches.length <= 3) {
            const qm = fullText.match(/(?:QTD|QTY|QUANT(?:IDADE)?)\s*[:.]?\s*(\d{1,3})\b/i);
            if (qm) qty = Math.max(1, Math.min(200, parseInt(qm[1], 10)));
          }
          for (const code of matches) {
            if (!foundTypes.has(code)) addRow(code, '', qty, p);
          }
        }
      }
    } finally {
      setBusy('');
    }

    if (!foundTypes.size) {
      if (typeof toast === 'function') toast('Nenhum código de suporte (ex.: ST-0011) detectado neste caderno.', true);
      return;
    }

    let added = 0;
    const now = new Date().toISOString();
    for (const [code, info] of foundTypes.entries()) {
      const total = Math.max(1, info.totalQty || 1);
      let idx = 0;
      const rows = info.rows.length ? info.rows : [{ ambiente: '', qty: total }];
      for (const r of rows) {
        const secLabel = r.ambiente ? `${r.ambiente} (${cad?.code || 'Caderno'})` : fallbackArea;
        for (let k = 0; k < r.qty; k++) {
          idx++;
          const tag = total > 1 ? `${code} #${idx}` : code;
          if (!findSpoolByTag(tag, dhCode)) {
            spoolSupportDb.push({
              id: 'support-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
              kind: 'support',
              number: tag,
              dh: dhNorm,
              area: typeof normalizeSector === 'function' ? normalizeSector(r.ambiente || fallbackArea) : (r.ambiente || fallbackArea),
              sectorName: secLabel,
              supportType: 'fixed',
              status: 'not-started',
              notes: `Tipo ${code} · Qtd total: ${total}${r.ambiente ? ` · Ambiente: ${r.ambiente} (${r.qty})` : ''} · Pág. ${info.page} · ${cad?.code || ''}`,
              createdAt: now,
              updatedAt: now
            });
            added++;
          }
        }
      }
    }
    if (added > 0 && typeof spoolSaveAuxiliary === 'function') spoolSaveAuxiliary();
    if (typeof renderSpools === 'function') renderSpools();
    refreshSpoolVisuals();
    if (typeof toast === 'function') {
      toast(added > 0
        ? `${added} suportes (${foundTypes.size} tipos) importados do caderno para a Lista de Suportes (${dhCode})!`
        : `Todos os ${foundTypes.size} tipos de suporte deste caderno já estavam cadastrados.`);
    }
  }

  function findSupportRecordByTag(tag, dhCode) {
    if (typeof spoolSupportDb === 'undefined' || !Array.isArray(spoolSupportDb)) return null;
    const norm = normalizeTag(tag);
    if (!norm) return null;
    const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhCode) : dhCode;
    return spoolSupportDb.find(it => {
      const itDh = typeof normalizeDh === 'function' ? normalizeDh(it.dh) : it.dh;
      return itDh === dhNorm && normalizeTag(it.number) === norm;
    }) || null;
  }

  async function countDedupSupportTagsOnPage(page) {
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const seenPositions = [];
    const countByCode = new Map();
    const isSamePos = (p, x, y, w, h) => {
      const dx = Math.abs(p.xPct - x);
      const dy = Math.abs(p.yPct - y);
      if (Math.hypot(dx, dy) < 0.0022) return true;
      return dx < ((p.wPct || 0.006) + (w || 0.006)) * 0.42
        && dy < ((p.hPct || 0.004) + (h || 0.004)) * 0.42;
    };
    const pushItem = (raw, xPct, yPct, wPct, hPct, isVertical) => {
      const matches = String(raw || '').match(SUPPORT_TAG_RE);
      if (!matches || !matches.length) return;
      matches.forEach((m, idx) => {
        const code = normalizeSupportCode(m);
        if (!code) return;
        const segW = isVertical ? wPct : (wPct / Math.max(1, matches.length));
        const segH = isVertical ? (hPct / Math.max(1, matches.length)) : hPct;
        const tokXPct = (!isVertical && matches.length > 1) ? Math.min(0.99, xPct - wPct * 0.5 + segW * (idx + 0.5)) : xPct;
        const tokYPct = (isVertical && matches.length > 1) ? Math.min(0.99, yPct - hPct * 0.5 + segH * (idx + 0.5)) : yPct;
        if (seenPositions.some(p => p.baseTag === code && isSamePos(p, tokXPct, tokYPct, segW, segH))) return;
        seenPositions.push({ baseTag: code, xPct: tokXPct, yPct: tokYPct, wPct: Math.max(0.004, segW), hPct: Math.max(0.004, segH) });
        countByCode.set(code, (countByCode.get(code) || 0) + 1);
      });
    };

    for (const it of (tc.items || [])) {
      const raw = (it.str || '').trim();
      if (!raw || !it.transform) continue;
      const tr = pdfjsLib.Util.transform(vp.transform, it.transform);
      const scaleX = Math.hypot(tr[0], tr[1]) || 10;
      const scaleY = Math.hypot(tr[2], tr[3]) || 10;
      const fontH = Math.max(scaleX, scaleY, 6);
      const isVertical = Math.abs(tr[1]) > Math.abs(tr[0]) * 1.4;
      const wPx = isVertical ? Math.max(fontH, 10) : Math.max(Math.abs((it.width || 0) * vp.scale), fontH * raw.length * 0.48, 12);
      const hPx = isVertical ? Math.max(Math.abs((it.width || 0) * vp.scale), fontH * raw.length * 0.48, 12) : Math.max(fontH, 10);
      const xPct = Math.min(0.995, Math.max(0.005, (isVertical ? tr[4] : (tr[4] + wPx * 0.5)) / vp.width));
      const yPct = Math.min(0.995, Math.max(0.005, (isVertical ? (tr[5] - hPx * 0.5) : (tr[5] - fontH * 0.35)) / vp.height));
      pushItem(raw, xPct, yPct, Math.min(0.15, wPx / vp.width), Math.min(0.15, hPx / vp.height), isVertical);
    }

    if (typeof page.getAnnotations === 'function') {
      try {
        const annots = await page.getAnnotations();
        for (const a of (annots || [])) {
          const raw = String(a?.contentsObj?.str ?? a?.contents ?? a?.fieldValue ?? a?.richText?.str ?? '').trim();
          if (!raw || !Array.isArray(a?.rect) || a.rect.length < 4) continue;
          const r = vp.convertToViewportRectangle(a.rect);
          const x1 = Math.min(r[0], r[2]), x2 = Math.max(r[0], r[2]);
          const y1 = Math.min(r[1], r[3]), y2 = Math.max(r[1], r[3]);
          const wPx = Math.max(10, x2 - x1), hPx = Math.max(8, y2 - y1);
          pushItem(raw, ((x1 + x2) * 0.5) / vp.width, ((y1 + y2) * 0.5) / vp.height, Math.min(0.15, wPx / vp.width), Math.min(0.15, hPx / vp.height), hPx > wPx * 1.4);
        }
      } catch (_) { }
    }
    return countByCode;
  }

  async function importAllProjectSupports(onProgress = null) {
    if (typeof spoolSupportDb === 'undefined' || !Array.isArray(spoolSupportDb)) {
      return { added: 0, updated: 0, totalTypes: 0, cadernosRead: 0, pranchasRead: 0 };
    }
    const report = (msg) => {
      if (typeof onProgress === 'function') onProgress(msg);
      else setBusy(msg);
    };

    try {
      report('Carregando catálogo e PDFs do projeto…');
      await ensurePdfJs();
      await ensureCatalog();
      if (!customDocs.length) {
        try { await loadCustomDocsFromIdb(); } catch (_) { }
        try { await pullCustomDocsRemote({ silent: true }); } catch (_) { }
      }
      const dhs = Array.isArray(catalog?.dhs) ? catalog.dhs : [];
      for (const d of dhs) {
        if (d.manifestUrl) await ensureManifest(d.id);
      }

      const allCadernos = getAllSupportCadernosPrioritized();
      const allPranchas = [];
      const seenPr = new Set();
      for (const [dhId, m] of manifests.entries()) {
        (Array.isArray(m?.suportes) ? m.suportes : []).forEach(p => {
          if (p?.id && !seenPr.has(p.id)) {
            seenPr.add(p.id);
            allPranchas.push({ ...p, dhId });
          }
        });
      }
      customDocs.filter(d => d.kind === 'suporte').forEach(p => {
        if (p?.id && !seenPr.has(p.id)) {
          seenPr.add(p.id);
          allPranchas.push({ ...p, dhId: p.dhId || activeDhId });
        }
      });

      let added = 0;
      let updated = 0;
      let cadernosRead = 0;
      let pranchasRead = 0;
      const importedTypes = new Set();
      const now = new Date().toISOString();

      // 1) Ler TODOS os Cadernos de Suportes (DF-SUP) e cadastrar por tipo + ambiente + quantidade + ficha técnica
      for (let ci = 0; ci < allCadernos.length; ci++) {
        const cad = allCadernos[ci];
        const dhEntry = dhs.find(d => d.id === cad.dhId);
        const dhCode = dhEntry?.dhCode || getActiveDhCode() || 'DH 04';
        const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhCode) : dhCode;
        const fallbackArea = cad ? `${cad.pavimento || ''} · ${cad.area || cad.code}`.replace(/^ · /, '') : 'Caderno de Suportes';

        report(`Lendo caderno ${ci + 1}/${allCadernos.length}: ${cad.code}…`);
        let idxMap;
        try {
          idxMap = await indexSupportCaderno(cad, null, { silent: true });
          cadernosRead++;
        } catch (err) {
          console.warn('ProjetosVistas: falha ao ler caderno de suportes', cad.code, err);
          continue;
        }

        // Mapeia códigos oficiais (com ficha técnica / score >= 40) por página deste caderno
        const pagePrimaryCodes = new Map();
        for (const [code, pageNum] of idxMap.entries()) {
          const info = supportInfoCache.get(code) || null;
          if (info && (!info.cadernoId || info.cadernoId === cad.id)) {
            if (!pagePrimaryCodes.has(pageNum)) pagePrimaryCodes.set(pageNum, new Set());
            pagePrimaryCodes.get(pageNum).add(code);
          }
        }

        for (const [code, pageNum] of idxMap.entries()) {
          const info = supportInfoCache.get(code) || null;
          if (info && info.cadernoId && info.cadernoId !== cad.id) continue;
          // Ignora falsos positivos de texto colado na mesma página de um suporte oficial
          // (ex.: ST-0003V / ST-0003S / ST-00030 quando ST-0003 já é o titular da página)
          if (!info) {
            const prims = pagePrimaryCodes.get(pageNum);
            const isGhostOfPrimary = prims && Array.from(prims).some(pCode =>
              code !== pCode && code.startsWith(pCode) && /^[0A-Z]$/.test(code.slice(pCode.length))
            );
            if (isGhostOfPrimary) continue;
          }
          importedTypes.add(code);

          const rows = Array.isArray(info?.environments) && info.environments.length
            ? info.environments
            : [{ ambiente: '', qty: Math.max(1, info?.totalQty || 1) }];
          const total = rows.reduce((sum, r) => sum + Math.max(1, r.qty || 1), 0);
          const structText = Array.isArray(info?.structure) ? info.structure.join(', ') : '';
          const fixText = Array.isArray(info?.fixation) ? info.fixation.join(', ') : '';

          let seq = 0;
          for (const r of rows) {
            const qty = Math.max(1, r.qty || 1);
            const loc = typeof window.spoolClassifySupportLocation === 'function'
              ? window.spoolClassifySupportLocation(r.ambiente || '', cad.code || '', fallbackArea)
              : { area: typeof normalizeSector === 'function' ? normalizeSector(r.ambiente || fallbackArea) : (r.ambiente || fallbackArea), sectorName: r.ambiente || fallbackArea, subArea: r.ambiente || '' };
            for (let k = 0; k < qty; k++) {
              seq++;
              const tag = total > 1 ? `${code} #${seq}` : code;
              const existing = findSupportRecordByTag(tag, dhCode);
              if (existing) {
                // Enriquece ficha técnica sem sobrescrever status já marcado
                let touched = false;
                if (!existing.cadernoCode && cad.code) { existing.cadernoCode = cad.code; touched = true; }
                if (!existing.cadernoPage && pageNum) { existing.cadernoPage = pageNum; touched = true; }
                if (!existing.diameter && info?.diameter) { existing.diameter = info.diameter; touched = true; }
                if (!existing.structure && structText) { existing.structure = structText; touched = true; }
                if (!existing.fixation && fixText) { existing.fixation = fixText; touched = true; }
                if (!existing.heightNote && info?.heightNote) { existing.heightNote = info.heightNote; touched = true; }
                if (!existing.subArea && loc.subArea) { existing.subArea = loc.subArea; touched = true; }
                if (touched) {
                  existing.updatedAt = now;
                  updated++;
                }
              } else {
                const techSummary = [
                  info?.diameter ? `Ø ${info.diameter}` : '',
                  structText,
                  fixText
                ].filter(Boolean).join(' · ');
                spoolSupportDb.push({
                  id: 'support-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
                  kind: 'support',
                  number: tag,
                  dh: dhNorm,
                  area: loc.area,
                  sectorName: loc.sectorName,
                  subArea: loc.subArea,
                  supportType: 'fixed',
                  status: 'not-started',
                  diameter: info?.diameter || '',
                  structure: structText,
                  fixation: fixText,
                  heightNote: info?.heightNote || '',
                  cadernoCode: cad.code || '',
                  cadernoPage: pageNum || null,
                  notes: `Tipo ${code}${r.ambiente ? ` · ${r.ambiente} (${qty})` : ''} · Pág. ${pageNum} · ${cad.code}${techSummary ? ` · ${techSummary}` : ''}`,
                  createdAt: now,
                  updatedAt: now
                });
                added++;
              }
            }
          }
        }
      }

      // 2) Ler Pranchas de Suportes (DE-SUP) para cadastrar suportes que ainda não vieram nos cadernos
      const pdfjs = await ensurePdfJs();
      for (let pi = 0; pi < allPranchas.length; pi++) {
        const pr = allPranchas[pi];
        const dhEntry = dhs.find(d => d.id === pr.dhId);
        const dhCode = dhEntry?.dhCode || getActiveDhCode() || 'DH 04';
        const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhCode) : dhCode;
        const areaLabel = pr.area || pr.code || 'Projeto de Suportes';
        const areaNorm = typeof normalizeSector === 'function' ? normalizeSector(areaLabel) : areaLabel;

        report(`Lendo prancha ${pi + 1}/${allPranchas.length}: ${pr.code}…`);
        let doc = null;
        try {
          if (!pr.arrayBuffer && !pr.storagePath && !pr.file) continue;
          doc = await loadPdfDocument(pdfjs, pr);
          pranchasRead++;
          const countByCode = new Map();
          for (let p = 1; p <= doc.numPages; p++) {
            const page = await doc.getPage(p);
            const pageCounts = await countDedupSupportTagsOnPage(page);
            for (const [code, cnt] of pageCounts.entries()) {
              countByCode.set(code, (countByCode.get(code) || 0) + cnt);
            }
          }
          for (const [code, qty] of countByCode.entries()) {
            // Se o código já foi importado de um Caderno oficial (DF-SUP) ou já existe no banco
            // para este DH, não cria instâncias extras a partir de repetições visuais na prancha
            // (plantas/cortes/legendas citam o mesmo suporte várias vezes).
            const alreadyInDb = spoolSupportDb.some(it => {
              const itDh = typeof normalizeDh === 'function' ? normalizeDh(it.dh) : it.dh;
              if (itDh !== dhNorm) return false;
              const base = typeof spoolSupportBaseCode === 'function'
                ? spoolSupportBaseCode(it.number)
                : normalizeSupportCode(String(it.number || '').replace(/\s*#\d+$/, ''));
              return base === code;
            });
            if (importedTypes.has(code) || alreadyInDb) continue;
            importedTypes.add(code);
            const info = supportInfoCache.get(code) || null;
            const structText = Array.isArray(info?.structure) ? info.structure.join(', ') : '';
            const fixText = Array.isArray(info?.fixation) ? info.fixation.join(', ') : '';
            const prLoc = typeof window.spoolClassifySupportLocation === 'function'
              ? window.spoolClassifySupportLocation('', pr.code || '', areaLabel)
              : { area: areaNorm, sectorName: areaLabel, subArea: pr.code || '' };
            for (let k = 1; k <= qty; k++) {
              const tag = qty > 1 ? `${code} #${k}` : code;
              if (!findSupportRecordByTag(tag, dhCode)) {
                spoolSupportDb.push({
                  id: 'support-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
                  kind: 'support',
                  number: tag,
                  dh: dhNorm,
                  area: prLoc.area,
                  sectorName: prLoc.sectorName,
                  subArea: prLoc.subArea,
                  supportType: 'fixed',
                  status: 'not-started',
                  diameter: info?.diameter || '',
                  structure: structText,
                  fixation: fixText,
                  heightNote: info?.heightNote || '',
                  cadernoCode: info?.cadernoCode || pr.code || '',
                  cadernoPage: info?.page || null,
                  notes: `Tipo ${code} · Prancha ${pr.code}${info?.page ? ` · Caderno ${info.cadernoCode} Pág. ${info.page}` : ''}`,
                  createdAt: now,
                  updatedAt: now
                });
                added++;
              }
            }
          }
        } catch (err) {
          console.warn('ProjetosVistas: falha ao ler prancha de suportes', pr.code, err);
        } finally {
          if (doc && typeof doc.destroy === 'function') {
            try { await doc.destroy(); } catch (_) { }
          }
        }
      }

      if ((added > 0 || updated > 0) && typeof spoolSaveAuxiliary === 'function') spoolSaveAuxiliary();
      if (typeof renderSpools === 'function') renderSpools();
      refreshSpoolVisuals();
      return { added, updated, totalTypes: importedTypes.size, cadernosRead, pranchasRead };
    } finally {
      if (typeof onProgress !== 'function') setBusy('');
    }
  }

  async function reconcileProjectSupports(onProgress = null) {
    if (typeof spoolSupportDb === 'undefined' || !Array.isArray(spoolSupportDb)) {
      return { removed: 0, preservedMarked: 0, codesChecked: 0 };
    }
    const report = (msg) => {
      if (typeof onProgress === 'function') onProgress(msg);
      else setBusy(msg);
    };

    try {
      report('Carregando cadernos e pranchas para reconciliar quantidades…');
      await ensurePdfJs();
      await ensureCatalog();
      if (!customDocs.length) {
        try { await loadCustomDocsFromIdb(); } catch (_) { }
        try { await pullCustomDocsRemote({ silent: true }); } catch (_) { }
      }
      const dhs = Array.isArray(catalog?.dhs) ? catalog.dhs : [];
      for (const d of dhs) {
        if (d.manifestUrl) await ensureManifest(d.id);
      }

      const allCadernos = getAllSupportCadernosPrioritized();
      const allPranchas = [];
      const seenPr = new Set();
      for (const [dhId, m] of manifests.entries()) {
        (Array.isArray(m?.suportes) ? m.suportes : []).forEach(p => {
          if (p?.id && !seenPr.has(p.id)) {
            seenPr.add(p.id);
            allPranchas.push({ ...p, dhId });
          }
        });
      }
      customDocs.filter(d => d.kind === 'suporte').forEach(p => {
        if (p?.id && !seenPr.has(p.id)) {
          seenPr.add(p.id);
          allPranchas.push({ ...p, dhId: p.dhId || activeDhId });
        }
      });

      // Mapa "DH|CODE" -> { cadernoQty, pranchaMaxQty }
      const expectedMap = new Map();
      const ensureExp = (dhNorm, code) => {
        const k = `${dhNorm}|${code}`;
        if (!expectedMap.has(k)) expectedMap.set(k, { cadernoQty: 0, pranchaMaxQty: 0 });
        return expectedMap.get(k);
      };

      // 1) Quantidades oficiais dos Cadernos (somente quando há tabela SETOR | AMBIENTE | TAG | QTDE)
      for (let ci = 0; ci < allCadernos.length; ci++) {
        const cad = allCadernos[ci];
        const dhEntry = dhs.find(d => d.id === cad.dhId);
        const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhEntry?.dhCode || getActiveDhCode() || 'DH 04') : (dhEntry?.dhCode || 'DH 04');
        report(`Verificando caderno ${ci + 1}/${allCadernos.length}: ${cad.code}…`);
        let idxMap;
        try {
          idxMap = await indexSupportCaderno(cad, null, { silent: true });
        } catch (_) { continue; }
        for (const [code] of idxMap.entries()) {
          const info = supportInfoCache.get(code) || null;
          if (!info || (info.cadernoId && info.cadernoId !== cad.id)) continue;
          const officialQty = (Array.isArray(info.environments) && info.environments.length)
            ? info.environments.reduce((s, r) => s + Math.max(1, r.qty || 1), 0)
            : 0;
          if (officialQty > 0) {
            const e = ensureExp(dhNorm, code);
            e.cadernoQty = Math.max(e.cadernoQty, officialQty);
          }
        }
      }

      // 2) Quantidades reais deduplicadas por posição (X/Y) nas Pranchas de Suportes
      const pdfjs = await ensurePdfJs();
      for (let pi = 0; pi < allPranchas.length; pi++) {
        const pr = allPranchas[pi];
        const dhEntry = dhs.find(d => d.id === pr.dhId);
        const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhEntry?.dhCode || getActiveDhCode() || 'DH 04') : (dhEntry?.dhCode || 'DH 04');
        if (!pr.arrayBuffer && !pr.storagePath && !pr.file) continue;
        report(`Contando suportes na prancha ${pi + 1}/${allPranchas.length}: ${pr.code}…`);
        let doc = null;
        try {
          doc = await loadPdfDocument(pdfjs, pr);
          const prCounts = new Map();
          for (let p = 1; p <= doc.numPages; p++) {
            const page = await doc.getPage(p);
            const pageCounts = await countDedupSupportTagsOnPage(page);
            for (const [code, cnt] of pageCounts.entries()) {
              prCounts.set(code, (prCounts.get(code) || 0) + cnt);
            }
          }
          for (const [code, cnt] of prCounts.entries()) {
            const e = ensureExp(dhNorm, code);
            e.pranchaMaxQty = Math.max(e.pranchaMaxQty, cnt);
          }
        } catch (err) {
          console.warn('ProjetosVistas: falha ao reconciliar prancha', pr.code, err);
        } finally {
          if (doc && typeof doc.destroy === 'function') {
            try { await doc.destroy(); } catch (_) { }
          }
        }
      }

      // 3) Primeiro roda normalização/limpeza de fantasmas e duplicatas ST-XXXX vs ST-XXXX #1
      const beforeTotal = spoolSupportDb.length;
      if (typeof spoolNormalizeSupportsInPlace === 'function') {
        spoolNormalizeSupportsInPlace();
      }

      // 4) Para cada (DH, CODE) com quantidade real conhecida, remove APENAS excedentes Pendentes ('not-started')
      const groups = new Map();
      spoolSupportDb.forEach(item => {
        if (!item || !item.number) return;
        const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(item.dh) : item.dh;
        const base = typeof spoolSupportBaseCode === 'function'
          ? spoolSupportBaseCode(item.number)
          : normalizeSupportCode(String(item.number).replace(/\s*#\d+$/, ''));
        if (!base) return;
        const k = `${dhNorm}|${base}`;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(item);
      });

      const idsToRemove = new Set();
      let codesChecked = 0;
      let preservedMarked = 0;
      for (const [k, items] of groups.entries()) {
        const exp = expectedMap.get(k);
        if (!exp) continue;
        const targetQty = exp.cadernoQty > 0 ? exp.cadernoQty : exp.pranchaMaxQty;
        if (!targetQty || targetQty <= 0) continue;
        codesChecked++;
        if (items.length <= targetQty) continue;

        const excess = items.length - targetQty;
        const marked = items.filter(it => it.status && it.status !== 'not-started');
        preservedMarked += marked.length;
        const pendings = items
          .filter(it => !it.status || it.status === 'not-started')
          .sort((a, b) => {
            const ma = String(a.number || '').match(/#(\d+)$/);
            const mb = String(b.number || '').match(/#(\d+)$/);
            const na = ma ? parseInt(ma[1], 10) : 0;
            const nb = mb ? parseInt(mb[1], 10) : 0;
            // Remove primeiro os maiores #N (ex.: #46..#24) que não existem na prancha
            return nb - na;
          });
        pendings.slice(0, excess).forEach(it => {
          if (it.id) idsToRemove.add(it.id);
        });
      }

      if (idsToRemove.size > 0) {
        spoolSupportDb = spoolSupportDb.filter(it => !idsToRemove.has(it.id));
        invalidateSpoolLookupIndex();
        if (typeof spoolSaveAuxiliary === 'function') spoolSaveAuxiliary();
      }
      const totalRemoved = Math.max(0, beforeTotal - spoolSupportDb.length);
      if (typeof renderSpools === 'function') renderSpools();
      refreshSpoolVisuals();
      return { removed: totalRemoved, preservedMarked, codesChecked };
    } finally {
      if (typeof onProgress !== 'function') setBusy('');
    }
  }

  /* ================= Auto-Cadastro de Spools a partir de Projetos (Cadernos & Pranchas) ================= */
  const AUTO_SPOOLS_SYNCED_KEY = 'obraflow_auto_spools_synced_docs_v5';

  function loadSyncedSpoolDocIds() {
    try {
      const raw = localStorage.getItem(AUTO_SPOOLS_SYNCED_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch (_) { return new Set(); }
  }

  function saveSyncedSpoolDocIds(set) {
    try { localStorage.setItem(AUTO_SPOOLS_SYNCED_KEY, JSON.stringify(Array.from(set))); } catch (_) { }
  }

  function findSpoolRecordByTag(tag, dhCode = getActiveDhCode()) {
    if (typeof spoolDb === 'undefined' || !Array.isArray(spoolDb)) return null;
    const norm = normalizeTag(tag);
    if (!norm) return null;
    const dhNorm = typeof normalizeDh === 'function' ? normalizeDh(dhCode) : dhCode;
    return spoolDb.find(it => {
      const itDh = typeof normalizeDh === 'function' ? normalizeDh(it.dh) : it.dh;
      if (itDh !== dhNorm) return false;
      const n = normalizeTag(it.number);
      return n === norm || n.endsWith('-' + norm) || n.endsWith('/' + norm) || n === ('SP' + norm);
    }) || null;
  }

  function formatDiameterFromInches(inches) {
    if (inches === null || inches === undefined || Number.isNaN(inches)) return '';
    const roundedHalf = Math.round(inches * 2) / 2;
    if (roundedHalf <= 0 || roundedHalf > 48) return '';
    if (Math.abs(roundedHalf - Math.floor(roundedHalf) - 0.5) < 0.01) {
      return `${Math.floor(roundedHalf)} 1/2"`;
    }
    return `${Math.round(roundedHalf)}"`;
  }

  function classifySpoolSectorFromDoc(doc, pageText = '') {
    const rawCombined = `${doc?.area || ''} ${doc?.pavimento || ''} ${doc?.code || ''} ${doc?.title || ''}`;
    const hay = `${rawCombined} ${String(pageText || '').slice(0, 500)}`.toLowerCase();
    let area = '';
    let sectorName = '';
    if (/0202-3\.0|0212-3\.0|anel\s*super\s*core/.test(hay) || (/cobertura|3\.0\d/.test(hay) && /super\s*core/.test(hay))) {
      area = 'cag';
      sectorName = 'CAG';
      return { area, sectorName, subArea: 'Anel Supercore' };
    } else if (/super\s*core|\bfw[\s._-]*scnr\b|\bscnr\b/.test(hay)) {
      area = 'supercore';
      sectorName = 'SUPERCORE';
      return { area, sectorName, subArea: '' };
    } else if (/corredor\s*ger\.?|gerador|0201-1\.0|0211-1\.0/.test(hay)) {
      area = 'gerador';
      sectorName = 'Corredor Gerador';
    } else if (/fan\s*wall.*(?:0?\d)?a\b|\bfw[\s_-]*a\b/.test(hay)) {
      area = 'fw-a';
      sectorName = 'Corredor FW A';
    } else if (/fan\s*wall.*(?:0?\d)?b\b|\bfw[\s_-]*b\b|corridor\s*side\s*b/.test(hay)) {
      area = 'fw-b';
      sectorName = 'Corredor FW B';
    } else if (/\bpdu\b/.test(hay)) {
      area = 'corredor-pdu';
      sectorName = 'Corredor PDU';
    } else if (/\brmu\b|trafo/.test(hay)) {
      area = 'rmus';
      sectorName = 'Salas RMUs';
    } else if (/\bcag\b|chiller|cobertura|3\.0\d|anel\s*principal|by\s*pass|shaft/.test(hay)) {
      area = 'cag';
      sectorName = 'CAG';
      let subArea = '';
      if (/0201-3\.0|0211-3\.0|anel\s*principal|by\s*pass/i.test(hay)) subArea = 'Anel Principal';
      else if (/0203-3\.0|0213-3\.0|shafts?\s*norte|cag\s*norte/i.test(hay)) subArea = 'CAG Norte / Shafts Norte';
      else if (/0204-3\.0|0214-3\.0|shafts?\s*sul|cag\s*sul/i.test(hay)) subArea = 'CAG Sul / Shafts Sul';
      return { area, sectorName, subArea };
    } else if (/fan\s*wall|0212-1\.0/.test(hay)) {
      area = 'fw-a';
      sectorName = 'Corredor FW A';
    } else {
      const fallback = doc?.area && !/enviado pelo usu/i.test(doc.area)
        ? doc.area
        : (doc?.pavimento || 'Projeto Hidráulico');
      if (typeof window.spoolResolveCanonicalSector === 'function') {
        const resolved = window.spoolResolveCanonicalSector(fallback, fallback);
        area = resolved.id;
        sectorName = resolved.name;
      } else {
        area = typeof normalizeSector === 'function' ? normalizeSector(fallback) : fallback;
        sectorName = fallback;
      }
    }
    return { area, sectorName };
  }

  function extractSpoolTableEntriesFromPage(items, fittingDerivRe) {
    const rows = buildVisualRowsFromItems(items);
    if (!rows.length) return [];
    const hasTableHeader = rows.some(r =>
      /\bTAG\b/i.test(r) && /(?:DI[ÂA]METRO|DESCRI[CÇ][AÃ]O|AMBIENTE|SETOR|QTD|COMPR)/i.test(r)
    );
    const byTag = new Map();
    // Padrão típico de tabela de caderno: [SETOR] [AMBIENTE] <TAG 4 dígitos> <DIÂMETRO "> [L mm] [QTD] [DESCRIÇÃO]
    const rowRe = /^(.*?)\b(\d{4})\b\s+(\d+(?:\s+\d+\/\d+|\s*\/\s*\d+|\.\d+)?\s*(?:"|''|”|″|POL\.?)|DN\s*\d{2,3})\s*(.*)$/i;
    for (const row of rows) {
      if (/\bTAG\b.*\bDI[ÂA]METRO\b/i.test(row)) continue;
      const m = row.match(rowRe);
      if (!m) continue;
      const prefix = String(m[1] || '').trim();
      const tag = m[2];
      const n = parseInt(tag, 10);
      if ((n >= 2020 && n <= 2035) || tag === '9900' || tag === '3931') continue;
      const rawDiam = String(m[3] || '').trim();
      const tail = String(m[4] || '').trim();
      // Se não há cabeçalho de tabela explícito, exige contexto de tubo/material/ambiente para evitar falsos positivos
      if (!hasTableHeader && !/(?:TUBO|ASTM|SCH|PONTA|CURVA|REDU|CHILLER|CORREDOR|GERADOR|FAN\s*WALL|SUPER\s*CORE|RAG|AAG)/i.test(row)) {
        continue;
      }
      const dnMatch = rawDiam.match(/^DN\s*(\d{2,3})$/i);
      const diamIn = dnMatch ? parseInt(dnMatch[1], 10) / 25.4 : parseDiameterInches(rawDiam);
      const diamStr = formatDiameterFromInches(diamIn);

      // Tenta extrair L (mm) e QTD do início do tail: ex. "180 1 TUBO ...", "1.750 1 TUBO ..." ou "4,190 6 TUBO ..."
      let lengthMm = 0;
      let description = tail;
      const lqMatch = tail.match(/^(\d{1,3}(?:[.,]\d{3})|\d{2,5})\s+(\d{1,3})\b\s*(.*)$/);
      if (lqMatch) {
        const lVal = parseInt(lqMatch[1].replace(/[.,]/g, ''), 10);
        const qVal = Math.max(1, parseInt(lqMatch[2], 10) || 1);
        if (lVal > 0 && lVal < 50000) lengthMm = lVal * qVal;
        description = lqMatch[3] || tail;
      } else {
        const lOnly = tail.match(/^(\d{1,3}(?:[.,]\d{3})|\d{2,5})\b\s*(.*)$/);
        if (lOnly) {
          const lVal = parseInt(lOnly[1].replace(/[.,]/g, ''), 10);
          if (lVal > 0 && lVal < 50000) lengthMm = lVal;
          description = lOnly[2] || tail;
        }
      }

      const prev = byTag.get(tag);
      const isSmallBranch = diamIn !== null && diamIn <= 4.1;
      const hasDerivText = fittingDerivRe.test(description);
      const geomKind = (isSmallBranch || hasDerivText) ? 'derivation' : 'straight';
      const circuit = /\bRAG\b/i.test(row) ? 'RAG' : (/\bAAG\b/i.test(row) ? 'AAG' : '');
      if (prev) {
        prev.lengthMm += lengthMm;
        if (!prev.diamStr && diamStr) prev.diamStr = diamStr;
        if (geomKind === 'derivation') prev.geomKind = 'derivation';
        if (!prev.circuit && circuit) prev.circuit = circuit;
        if (!prev.contextText && (prefix || description)) prev.contextText = `${prefix} ${description}`.trim();
      } else {
        byTag.set(tag, {
          tag,
          diamStr,
          lengthMm,
          geomKind,
          circuit,
          contextText: `${prefix} ${description}`.trim()
        });
      }
    }
    return Array.from(byTag.values());
  }

  async function importSpoolsFromDocs(docs, onProgress = null) {
    if (typeof spoolDb === 'undefined' || !Array.isArray(spoolDb)) {
      return { added: 0, updated: 0, preserved: 0, cadernosRead: 0, pranchasRead: 0 };
    }
    const list = (Array.isArray(docs) ? docs : []).filter(Boolean);
    if (!list.length) return { added: 0, updated: 0, preserved: 0, cadernosRead: 0, pranchasRead: 0 };

    const report = (msg) => {
      if (typeof onProgress === 'function') onProgress(msg);
      else setBusy(msg);
    };

    // Cadernos primeiro (possuem BOM completo com diâmetro, reto/derivação e circuito), depois Pranchas
    const cadernos = list.filter(d => d.kind === 'caderno' || (!d.kind && d.pages > 1));
    const pranchas = list.filter(d => d.kind === 'prancha' || (!d.kind && !(d.pages > 1)));

    const fittingDerivRe = /\b(CURVA|ELBOW|JOELHO|REDU[CÇ][AÃ]O|REDUCER|WELDOLET|SOCKOLET|DERIVA[CÇ][AÃ]O|LATERAL|RAMAL|FECHAMENTO|CAVALETE|T[EÊ]\s+(?:DE\s+)?(?:REDU|IGUAL|SOLD|90|RANH)|TEE\s+(?:RED|EQUAL|90|WELD))\b/i;

    let added = 0;
    let updated = 0;
    let preserved = 0;
    let cadernosRead = 0;
    let pranchasRead = 0;
    const now = new Date().toISOString();

    try {
      const pdfjs = await ensurePdfJs();
      await ensureCatalog();
      const dhs = Array.isArray(catalog?.dhs) ? catalog.dhs : [];

      const resolveDh = (doc) => {
        if (doc.dhCode) return typeof normalizeDh === 'function' ? normalizeDh(doc.dhCode) : doc.dhCode;
        const dhEntry = dhs.find(d => d.id === doc.dhId);
        const raw = dhEntry?.dhCode || getActiveDhCode() || 'DH 04';
        return typeof normalizeDh === 'function' ? normalizeDh(raw) : raw;
      };

      // 1) Cadernos de Fabricação de Spools
      for (let ci = 0; ci < cadernos.length; ci++) {
        const cad = cadernos[ci];
        const dhNorm = resolveDh(cad);
        report(`Lendo spools do caderno ${ci + 1}/${cadernos.length}: ${cad.code}…`);
        let doc = null;
        try {
          if (!cad.arrayBuffer && !cad.storagePath && !cad.file) continue;
          doc = await loadPdfDocument(pdfjs, cad);
          cadernosRead++;
          const seenInDoc = new Set();

          for (let p = 1; p <= doc.numPages; p++) {
            const page = await doc.getPage(p);
            const tc = await page.getTextContent();
            const items = tc.items || [];
            const text = items.map(i => i.str).join(' ').replace(/\s+/g, ' ');

            // 1) Tenta ler página de tabela/lista de spools (ex.: SETOR | AMBIENTE | TAG | DIÂMETRO | L | QTD. | DESCRIÇÃO)
            const tableEntries = extractSpoolTableEntriesFromPage(items, fittingDerivRe);
            let pageEntries = [];

            if (tableEntries.length > 0) {
              pageEntries = tableEntries.map(entry => {
                const loc = classifySpoolSectorFromDoc(cad, entry.contextText || text);
                const forcedType = typeof window.spoolResolveForcedTypeBySectorDiameter === 'function'
                  ? window.spoolResolveForcedTypeBySectorDiameter(loc.area, entry.diamStr)
                  : '';
                const geomKind = forcedType === 'branch'
                  ? 'derivation'
                  : (forcedType === 'straight' ? 'straight' : entry.geomKind);
                return {
                  tag: entry.tag,
                  diamStr: entry.diamStr,
                  lengthMeters: entry.lengthMm > 0 ? +(entry.lengthMm / 1000).toFixed(3) : null,
                  geomKind,
                  spoolType: geomKind === 'derivation' ? 'branch' : 'straight',
                  circuit: entry.circuit,
                  loc
                };
              });
            } else {
              // 2) Página de ficha individual de spool
              const spMatch = text.match(/SPOOL\s*(?:N[oº°]?\.?|#)?\s*:?\s*(\d{4})\b/i)
                || text.match(/\bTAG\s*[:\-]\s*(\d{4})\b/i);
              const tags = spMatch ? [spMatch[1]] : Array.from(new Set((text.match(/\b\d{4}\b/g) || []).filter(t => {
                const n = parseInt(t, 10);
                return !(n >= 2020 && n <= 2035) && t !== '9900' && t !== '3931';
              })));
              if (!tags.length || tags.length > 6) continue;

              const [tubSec = '', conSec = ''] = text.split(/CONEX[ÕO]ES/i);
              const tubDiamMatch = tubSec.match(/(?:PONTA\s*RETA|SCH\s*\d+|TUBO[^"]*?|Ø)\s*(\d+(?:[\s.\-]*1\/2|\.\d+)?)\s*(?:"|''|POL)|(\d+(?:[\s.\-]*1\/2|\.\d+)?)\s*(?:"|''|POL)\s*(?:SCH|A53|API|CARBONO|PONTA)|DN\s*(\d{2,3})/i);
              const mainDiamIn = tubDiamMatch
                ? (tubDiamMatch[3] ? parseDiameterInches(`DN ${tubDiamMatch[3]}`) : parseDiameterInches(tubDiamMatch[1] || tubDiamMatch[2]))
                : null;
              const diamStr = formatDiameterFromInches(mainDiamIn);
              const loc = classifySpoolSectorFromDoc(cad, text);
              const forcedType = (mainDiamIn !== null && typeof window.spoolResolveForcedTypeBySectorDiameter === 'function')
                ? window.spoolResolveForcedTypeBySectorDiameter(loc.area, mainDiamIn)
                : '';
              const typMatch = text.match(/T[ÍI]PICOS\s*=\s*(\d+)/i);
              const isTypicalMulti = typMatch ? parseInt(typMatch[1], 10) >= 3 : false;
              const isSmallBranch = mainDiamIn !== null && mainDiamIn <= 4.1;
              const hasCurveOrRed = fittingDerivRe.test(conSec || text);
              const geomKind = forcedType === 'branch'
                ? 'derivation'
                : (forcedType === 'straight'
                  ? 'straight'
                  : ((isTypicalMulti || isSmallBranch || hasCurveOrRed) ? 'derivation' : 'straight'));
              const spoolType = geomKind === 'derivation' ? 'branch' : 'straight';
              const circuit = /\bRAG\b/i.test(text) ? 'RAG' : (/\bAAG\b/i.test(text) ? 'AAG' : '');

              pageEntries = tags.map(tag => ({
                tag,
                diamStr,
                lengthMeters: null,
                geomKind,
                spoolType,
                circuit,
                loc
              }));
            }

            for (const entry of pageEntries) {
              const { tag, diamStr, lengthMeters, geomKind, spoolType, circuit, loc } = entry;
              const tk = normalizeTag(tag);
              if (!tk) continue;
              cadernoGeomCache[tk] = geomKind;
              const firstSeenInDoc = !seenInDoc.has(tk);
              seenInDoc.add(tk);

              const existing = findSpoolRecordByTag(tag, dhNorm);
              if (existing) {
                // Preserva 100% do status, datas e histórico já cadastrados; apenas enriquece dados técnicos faltantes
                if (firstSeenInDoc) preserved++;
                let touched = false;
                if (!existing.diameter && diamStr) { existing.diameter = diamStr; touched = true; }
                if (!existing.circuit && circuit) { existing.circuit = circuit; touched = true; }
                if ((existing.lengthMeters === null || existing.lengthMeters === undefined || existing.lengthMeters === '') && lengthMeters !== null) {
                  existing.lengthMeters = lengthMeters;
                  touched = true;
                }
                const forcedType = typeof window.spoolResolveForcedTypeBySectorDiameter === 'function'
                  ? window.spoolResolveForcedTypeBySectorDiameter(existing.area || loc.area, existing.diameter || diamStr)
                  : '';
                if (forcedType && existing.type !== 'valve' && existing.type !== forcedType) {
                  existing.type = forcedType;
                  touched = true;
                } else if (!existing.type && spoolType) {
                  existing.type = spoolType;
                  touched = true;
                }
                if (!existing.cadernoCode && cad.code) { existing.cadernoCode = cad.code; touched = true; }
                if (!existing.cadernoPage && p) { existing.cadernoPage = p; touched = true; }
                const inferredSub = loc.subArea || (typeof window.spoolInferAutoSubArea === 'function' ? window.spoolInferAutoSubArea(existing) : '');
                if (inferredSub && !existing.subArea) { existing.subArea = inferredSub; touched = true; }
                if (touched) {
                  existing.updatedAt = now;
                  updated++;
                }
              } else {
                const forcedType = typeof window.spoolResolveForcedTypeBySectorDiameter === 'function'
                  ? window.spoolResolveForcedTypeBySectorDiameter(loc.area, diamStr)
                  : '';
                const effectiveType = (forcedType && spoolType !== 'valve') ? forcedType : spoolType;
                const newRec = {
                  id: 'sp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
                  number: String(tag).trim(),
                  part: '',
                  dh: dhNorm,
                  area: loc.area,
                  sectorName: loc.sectorName,
                  subArea: loc.subArea || '',
                  type: effectiveType,
                  diameter: diamStr,
                  circuit,
                  lengthMeters: lengthMeters,
                  status: 'not-started',
                  cadernoCode: cad.code || '',
                  cadernoPage: p,
                  notes: `Caderno ${cad.code} (Pág. ${p})`,
                  createdAt: now,
                  updatedAt: now
                };
                if (!newRec.subArea && typeof window.spoolInferAutoSubArea === 'function') {
                  newRec.subArea = window.spoolInferAutoSubArea(newRec);
                }
                spoolDb.push(newRec);
                added++;
              }
            }
          }
          saveGeomCache();
        } catch (err) {
          console.warn('ProjetosVistas: falha ao ler spools do caderno', cad.code, err);
        } finally {
          if (doc && typeof doc.destroy === 'function') {
            try { await doc.destroy(); } catch (_) { }
          }
        }
      }

      // 2) Pranchas 2D de Tubos
      for (let pi = 0; pi < pranchas.length; pi++) {
        const pr = pranchas[pi];
        const dhNorm = resolveDh(pr);
        report(`Lendo spools da prancha ${pi + 1}/${pranchas.length}: ${pr.code}…`);
        let doc = null;
        try {
          if (!pr.arrayBuffer && !pr.storagePath && !pr.file) continue;
          doc = await loadPdfDocument(pdfjs, pr);
          pranchasRead++;
          const ranges = (Array.isArray(pr.tagRanges) && pr.tagRanges.length && !revOverrides.has(String(pr.id || ''))) ? pr.tagRanges : null;
          const tagCounts = new Map();
          let combinedPageText = '';

          for (let p = 1; p <= doc.numPages; p++) {
            const page = await doc.getPage(p);
            const vp = page.getViewport({ scale: 1 });
            const [tc, annots] = await Promise.all([
              page.getTextContent(),
              page.getAnnotations().catch(() => [])
            ]);
            const collectPranchaRaw = (raw, xPct, yPct) => {
              if (!raw) return;
              if (combinedPageText.length < 600) combinedPageText += ' ' + raw;
              if (xPct > 0.80 && yPct > 0.84) return; // ignora carimbo
              const matches = raw.match(/\b\d{4}\b/g);
              if (!matches) return;
              for (const m of matches) {
                const n = parseInt(m, 10);
                if (n >= 2020 && n <= 2035) continue;
                if (m === '9900' || m === '3931') continue;
                if (ranges && !ranges.some(([min, max]) => n >= min && n <= max)) continue;
                if (!ranges && (n < 100 || n > 9999)) continue;
                tagCounts.set(m, (tagCounts.get(m) || 0) + 1);
              }
            };
            for (const item of tc.items || []) {
              const raw = String(item.str || '').trim();
              if (!raw) continue;
              const tx = window.pdfjsLib.Util.transform(vp.transform, item.transform);
              collectPranchaRaw(raw, tx[4] / (vp.width || 1), tx[5] / (vp.height || 1));
            }
            for (const annot of annots || []) {
              const raw = String(annot?.contentsObj?.str ?? annot?.contents ?? annot?.fieldValue ?? '').trim();
              if (!raw || !Array.isArray(annot?.rect) || annot.rect.length !== 4) continue;
              try {
                const r = vp.convertToViewportRectangle(annot.rect);
                const xPct = ((r[0] + r[2]) * 0.5) / (vp.width || 1);
                const yPct = ((r[1] + r[3]) * 0.5) / (vp.height || 1);
                collectPranchaRaw(raw, xPct, yPct);
              } catch (_) { }
            }
          }

          const loc = classifySpoolSectorFromDoc(pr, combinedPageText);
          for (const [tag, occ] of tagCounts.entries()) {
            const tk = normalizeTag(tag);
            const existing = findSpoolRecordByTag(tag, dhNorm);
            if (existing) {
              // Nunca altera status ou histórico existente
              preserved++;
              continue;
            }
            const cachedGeom = cadernoGeomCache[tk];
            const spoolType = (cachedGeom === 'derivation' || occ >= 3) ? 'branch' : 'straight';
            spoolDb.push({
              id: 'sp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
              number: String(tag).trim(),
              part: '',
              dh: dhNorm,
              area: loc.area,
              sectorName: loc.sectorName,
              type: spoolType,
              diameter: '',
              circuit: '',
              lengthMeters: null,
              status: 'not-started',
              cadernoCode: pr.code || '',
              notes: `Prancha ${pr.code}`,
              createdAt: now,
              updatedAt: now
            });
            added++;
          }
        } catch (err) {
          console.warn('ProjetosVistas: falha ao ler spools da prancha', pr.code, err);
        } finally {
          if (doc && typeof doc.destroy === 'function') {
            try { await doc.destroy(); } catch (_) { }
          }
        }
      }

      if ((added > 0 || updated > 0) && typeof spoolSaveAll === 'function') {
        spoolSaveAll(spoolDb, { syncDelayMs: 100 });
      }
      if (typeof renderSpools === 'function' && (added > 0 || updated > 0)) {
        renderSpools();
      }
      refreshSpoolVisuals();
      return { added, updated, preserved, cadernosRead, pranchasRead };
    } finally {
      if (typeof onProgress !== 'function') setBusy('');
    }
  }

  async function importAllProjectSpools(onProgress = null, options = {}) {
    const onlyNew = !!options?.onlyNew;
    await ensureCatalog();
    try { await loadCustomDocsFromIdb(); } catch (_) { }
    const dhs = Array.isArray(catalog?.dhs) ? catalog.dhs : [];
    for (const d of dhs) {
      if (d.manifestUrl) await ensureManifest(d.id);
    }

    const allDocs = [];
    const seenIds = new Set();
    const pushDoc = (doc, kind, dhId) => {
      if (!doc || !doc.id || seenIds.has(doc.id)) return;
      seenIds.add(doc.id);
      allDocs.push({ ...doc, kind, dhId: doc.dhId || dhId });
    };

    for (const [dhId, m] of manifests.entries()) {
      (Array.isArray(m?.cadernos) ? m.cadernos : []).forEach(c => pushDoc(c, 'caderno', dhId));
      (Array.isArray(m?.pranchas) ? m.pranchas : []).forEach(p => pushDoc(p, 'prancha', dhId));
    }
    customDocs.filter(d => d.kind === 'caderno' || d.kind === 'prancha').forEach(d => {
      pushDoc(d, d.kind, d.dhId || activeDhId);
    });

    const syncedSet = loadSyncedSpoolDocIds();
    const docsToScan = onlyNew ? allDocs.filter(d => !syncedSet.has(d.id)) : allDocs;
    if (!docsToScan.length) {
      return { added: 0, updated: 0, preserved: 0, cadernosRead: 0, pranchasRead: 0 };
    }

    const res = await importSpoolsFromDocs(docsToScan, onProgress);
    if (res && (res.cadernosRead > 0 || res.pranchasRead > 0)) {
      docsToScan.forEach(d => syncedSet.add(d.id));
      saveSyncedSpoolDocIds(syncedSet);
    }
    return res;
  }

  /* ================= Motor de Cadernos de Fabricação (Tubos & Suportes) ================= */
  const SUPPORT_TAG_FLEX_RE = /(?<![A-Z0-9])(ST|SUP|SM|SF|SG|SA|SH|SP)\s*[-–—_.]?\s*(\d{2,5}[A-Z]?)(?![A-Z0-9])/gi;
  const SUPPORT_TAG_COMPACT_RE = /(?<![A-Z0-9])(ST|SUP|SM|SF|SG|SA|SH|SP)[-–—_.]+(\d{2,4}(?:[A-Z](?![A-Z0-9]))?)(?![A-Z0-9])/gi;

  function extractSupportCodesFromPageText(items, visualRows = null) {
    const fullText = (items || []).map(i => i.str || '').join(' ');
    const codes = new Set();
    const scanText = (txt, re) => {
      if (!txt) return;
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(txt)) !== null) {
        codes.add(normalizeSupportCode(`${m[1]}-${m[2]}`));
      }
    };
    scanText(fullText, SUPPORT_TAG_FLEX_RE);
    if (Array.isArray(visualRows) && visualRows.length) {
      for (const row of visualRows) {
        scanText(row, SUPPORT_TAG_FLEX_RE);
      }
    }
    // Só tenta reconstruir texto compactado (sem espaços) quando a página NÃO teve
    // códigos reconhecidos com espaçamento normal (ex.: AutoCAD/Revit exportando
    // "S","T","-","0","1","5","6" em itens separados). Rodar compactText sempre
    // colava "ST-0003" + "VISTA"/"SUPORTE"/"0" gerando fantasmas ST-0003V/S/0.
    if (!codes.size) {
      const compactText = (items || []).map(i => (i.str || '').trim()).join('');
      scanText(compactText, SUPPORT_TAG_COMPACT_RE);
      if (!codes.size && Array.isArray(visualRows) && visualRows.length) {
        for (const row of visualRows) {
          scanText(row.replace(/\s+/g, ''), SUPPORT_TAG_COMPACT_RE);
        }
      }
    }
    return { fullText, codes: Array.from(codes) };
  }

  function buildVisualRowsFromItems(items) {
    const rowMap = new Map();
    for (const it of (items || [])) {
      const s = (it.str || '').trim();
      if (!s) continue;
      const yKey = Math.round((it.transform?.[5] || 0) / 4);
      if (!rowMap.has(yKey)) rowMap.set(yKey, []);
      rowMap.get(yKey).push({ x: it.transform?.[4] || 0, s });
    }
    return Array.from(rowMap.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([, cols]) => cols.sort((a, b) => a.x - b.x).map(c => c.s).join(' '));
  }

  function extractSupportPageTechDetails(fullText, visualRows, code) {
    const text = String(fullText || '').replace(/\s+/g, ' ');
    const normCode = normalizeSupportCode(code);

    // Diâmetros dos tubos (prioriza menção na cambota / tubo)
    const diameters = new Set();
    const pipeRe = /(?:CAMBOTA[^0-9Ø⌀]{0,40}?(?:TUBOS?\s+DE\s+)?|PARA\s+TUBOS?\s+DE\s+|TUBO\s+DE\s+)[Ø⌀]?\s*(\d+(?:\s+\d+\/\d+|\s*\/\s*\d+)?\s*(?:"|''|”|″|POL\.?))/gi;
    let dm;
    while ((dm = pipeRe.exec(text)) !== null) {
      const d = dm[1].replace(/\s+/g, ' ').replace(/(?:''|”|″|POL\.?)/gi, '"').trim();
      if (d) diameters.add(d);
    }

    // Estrutura / Perfis metálicos
    const structure = [];
    const addUnique = (arr, label) => { if (label && !arr.includes(label)) arr.push(label); };
    const vigaRe = /VIGA\s+U\s+(?:DE\s+)?(\d+(?:\s*1\/2)?\s*"?)(?:\s*[-–]\s*\d+[ªº]?\s*ALMA)?/gi;
    let vm;
    while ((vm = vigaRe.exec(text)) !== null) {
      const sz = vm[1].replace(/\s+/g, ' ').trim();
      addUnique(structure, `Viga U ${sz.endsWith('"') ? sz : sz + '"'}`);
    }
    if (/PERFIL(?:ADO)?\s*38\s*[xX]\s*38/i.test(text)) {
      addUnique(structure, /CHAPA\s*#?\s*12/i.test(text) ? 'Perfilado 38x38 #12' : 'Perfilado 38x38');
    } else if (/PERFIL(?:ADO)?\s*(\d+\s*[xX]\s*\d+)/i.test(text)) {
      const pm = text.match(/PERFIL(?:ADO)?\s*(\d+\s*[xX]\s*\d+)/i);
      if (pm) addUnique(structure, `Perfilado ${pm[1].replace(/\s+/g, '')}`);
    }
    if (/SAPATA\s+200\s*[xX]\s*100/i.test(text)) addUnique(structure, 'Sapata 200x100 #5/16"');
    else if (/\bSAPATA\b/i.test(text)) addUnique(structure, 'Sapata metálica');
    if (/NERVURA\s+DE\s+REFOR[ÇC]O/i.test(text)) addUnique(structure, 'Nervura de Reforço');
    if (/CANTONEIRA(?:\s+DE\s+REFOR[ÇC]O)?(?:\s+EM\s+L)?(?:\s+COM)?\s+4\s+FUROS/i.test(text)) addUnique(structure, 'Cantoneira 4 Furos');
    else if (/\bCANTONEIRA\b/i.test(text)) addUnique(structure, 'Cantoneira');
    if (/JUN[ÇC][ÃA]O\s+PLANA/i.test(text)) addUnique(structure, 'Junção Plana L');
    if (/M[ÃA]O\s+FRANCESA/i.test(text)) addUnique(structure, 'Mão Francesa');
    if (/CAMBOTA\s+(?:DE|EM)\s+BORRACHA/i.test(text)) addUnique(structure, 'Cambota de Borracha');

    // Fixação / Ancoragem
    const fixation = [];
    const chumb = text.match(/CHUMBADOR\s+([A-Z]{1,4}\s*\d{2,4})/i);
    if (chumb) addUnique(fixation, `Chumbador ${chumb[1].replace(/\s+/g, '').toUpperCase()}`);
    else if (/\bCHUMBADOR\b/i.test(text)) addUnique(fixation, 'Chumbador');

    const vergRe = /VERGALH[ÃA]O\s+(?:ROSQUEADO|GALVANIZADO|COM\s+ROSCA\s+TOTAL)[^,;()\n]{0,35}?([Ø⌀]?\s*\d+\/\d+\s*"(?:\s*[xX]\s*\d+\s*(?:mm)?)?)/gi;
    let rg;
    while ((rg = vergRe.exec(text)) !== null) {
      addUnique(fixation, `Vergalhão ${rg[1].replace(/\s+/g, ' ').trim()}`);
    }
    if (/PARAFUSO\s+SEXTAVADO/i.test(text)) {
      const pf = text.match(/PARAFUSO\s+SEXTAVADO\s*[Ø⌀]?\s*(\d+\/\d+"\s*[xX]\s*\d+")/i);
      addUnique(fixation, pf ? `Parafuso ${pf[1].replace(/\s+/g, '')} c/ bucha` : 'Parafuso Sextavado c/ bucha');
    }
    if (/ARRUELA\s+LOSANGULAR/i.test(text)) addUnique(fixation, 'Arruela Losangular');
    if (/\bSOLDA\b/i.test(text)) addUnique(fixation, 'Solda');

    // Tabela SETOR | AMBIENTE | TAG | QTDE.
    const environments = [];
    let totalQty = 0;
    const pushEnv = (amb, qty) => {
      const ambClean = String(amb || '').replace(/\b(AMBIENTE|TAG|QTDE\.?)\b/gi, '').replace(/\s+/g, ' ').trim();
      if (!qty || qty < 1 || qty > 300) return;
      if (environments.some(e => e.ambiente === ambClean && e.qty === qty)) return;
      environments.push({ ambiente: ambClean, qty });
      totalQty += qty;
    };
    for (const line of (visualRows || [])) {
      const rm = line.match(/SETOR\s*\d+\s+(.+?)\s+((?:ST|SUP|SM|SF|SG|SA|SH|SP)\s*[-–—_]?\s*\d{2,5}[A-Z]?)\s+(\d{1,3})\b/i);
      if (rm && normalizeSupportCode(rm[2]) === normCode) {
        pushEnv(rm[1], parseInt(rm[3], 10));
      }
    }
    if (!environments.length) {
      const tableRe = /SETOR\s*\d+\s+([^|]{2,60}?)\s+((?:ST|SUP|SM|SF|SG|SA|SH|SP)\s*[-–—_]?\s*\d{2,5}[A-Z]?)\s+(\d{1,3})\b/gi;
      let tm;
      while ((tm = tableRe.exec(text)) !== null) {
        if (normalizeSupportCode(tm[2]) === normCode) {
          pushEnv(tm[1], parseInt(tm[3], 10));
        }
      }
    }

    // Altura / Notas de campo
    let heightNote = '';
    const notaMatch = text.match(/NOTA\s*:\s*([^]{10,220}?)(?:SUPORTE\s+ST|SETOR\s+AMBIENTE|ISO\s+A4|HEATING|$)/i);
    if (notaMatch) {
      heightNote = notaMatch[1].replace(/\s+/g, ' ').trim().slice(0, 180);
    } else {
      const altMatch = text.match(/(?:AJUSTAR\s+ALTURA\s+IN\s+LOCO|CONFERIR\s+MEDIDAS?\s+(?:NO\s+LOCAL|IN\s+LOCO))\s*[:\-]?\s*(\d[\d.,]*\s*mm)?/i);
      const mmNear = text.match(/(\d[\d.,]{2,5}\s*mm)\s+(?:AJUSTAR\s+ALTURA|CONFERIR\s+MEDIDAS?)/i);
      if (altMatch) heightNote = altMatch[0].replace(/\s+/g, ' ').trim();
      else if (mmNear) heightNote = `${mmNear[1]} (conferir in loco)`;
    }

    return {
      diameter: Array.from(diameters).join(' / '),
      structure,
      fixation,
      environments,
      totalQty,
      heightNote
    };
  }

  async function indexSupportCaderno(cad, existingDoc = null, { silent = false } = {}) {
    if (!cad) return new Map();
    const revOv = revOverrides.get(String(cad.id || ''));
    const verSig = revOv?.updatedAt || cad.updatedAt || '';
    const pageSig = revOv?.pages || cad.pages || 0;
    const sizeSig = revOv?.arrayBuffer?.byteLength || cad.arrayBuffer?.byteLength || 0;
    const key = `${cad.id}::${verSig}::${pageSig}::${sizeSig}::${cad.file || cad.code || ''}`;
    let index = cadernoTagIndexCache.get(key);
    if (index && supportCadernoIndexedKeys.has(key)) return index;

    if (!index) {
      index = new Map();
      cadernoTagIndexCache.set(key, index);
    }
    const scoreByCode = new Map();
    const pdfjs = await ensurePdfJs();
    let doc = existingDoc;
    let shouldDestroy = false;
    if (!doc) {
      if (!revOv?.arrayBuffer && !revOv?.storagePath && !cad.arrayBuffer && !cad.storagePath && !cad.file) return index;
      doc = await loadPdfDocument(pdfjs, cad);
      shouldDestroy = true;
    }

    cadernoIndexing = true;
    if (!silent) setBusy(`Lendo fichas de suportes em ${cad.code} (${doc.numPages} pág.)…`);
    try {
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        const tc = await page.getTextContent();
        const items = tc.items || [];
        const visualRows = buildVisualRowsFromItems(items);
        let { fullText, codes } = extractSupportCodesFromPageText(items, visualRows);
        // Sempre lê anotações PDF (AutoCAD SHX Text), mesclando com o texto da página
        // para não perder códigos quando o carimbo TrueType já teve alguma correspondência.
        if (typeof page.getAnnotations === 'function') {
          try {
            const annots = await page.getAnnotations();
            const annotItems = (annots || [])
              .map(a => ({ str: String(a?.contentsObj?.str ?? a?.contents ?? a?.fieldValue ?? a?.richText?.str ?? '').trim() }))
              .filter(a => a.str);
            if (annotItems.length) {
              const fromAnnots = extractSupportCodesFromPageText(annotItems);
              if (fromAnnots.fullText) {
                fullText = (fullText ? fullText + ' ' : '') + fromAnnots.fullText;
              }
              if (fromAnnots.codes.length) {
                const mergedCodes = new Set(codes);
                fromAnnots.codes.forEach(c => mergedCodes.add(c));
                codes = Array.from(mergedCodes);
              }
            }
          } catch (_) { }
        }
        if (!codes.length) continue;

        const normalizedText = fullText.replace(SUPPORT_TAG_FLEX_RE, (_, a, b) => normalizeSupportCode(`${a}-${b}`));

        for (const code of codes) {
          const escCode = code.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
          const hasTitleHeading = new RegExp(`(?:SUPORTE|VISTA\\s+(?:FRONTAL|LATERAL|3D|SUPERIOR|ISOM[ÉE]TRICA)|3D\\s+ORTHO)\\s*[-–:]?\\s*${escCode}\\b`, 'i').test(normalizedText);
          const hasSpoolNo = new RegExp(`SPOOL\\s*No\\s*:\\s*${escCode}\\b`, 'i').test(normalizedText);
          let score = 5;
          if (hasTitleHeading) score = 100;
          else if (hasSpoolNo || codes.length === 1) score = 80;
          else if (codes.length <= 3) score = 40;

          const prevScore = scoreByCode.get(code) || 0;
          if (!index.has(code) || score > prevScore) {
            scoreByCode.set(code, score);
            index.set(code, p);
          }

          if (score >= 40) {
            const existingInfo = supportInfoCache.get(code);
            if (!existingInfo || score >= (existingInfo.score || 0)) {
              const details = extractSupportPageTechDetails(normalizedText, visualRows, code);
              supportInfoCache.set(code, {
                code,
                cadernoId: cad.id,
                cadernoCode: cad.code,
                dhId: cad.dhId || activeDhId,
                page: p,
                numPages: doc.numPages,
                score,
                ...details
              });
            }
          }
        }
      }
      supportCadernoIndexedKeys.add(key);
    } finally {
      cadernoIndexing = false;
      if (!silent) setBusy('');
      if (shouldDestroy && doc && typeof doc.destroy === 'function') {
        try { await doc.destroy(); } catch (_) { }
      }
    }
    return index;
  }

  async function lookupSupportInfoInCadernos(baseCode, { silent = true } = {}) {
    const norm = normalizeSupportCode(String(baseCode || '').replace(/\s*#\d+$/, ''));
    if (!norm) return null;
    const cachedHit = getCachedSupportInfo(norm);
    if (cachedHit) return cachedHit;
    if (supportLookupInFlight.has(norm)) return supportLookupInFlight.get(norm);

    const loose = supportCodeLooseKey(norm);
    const job = (async () => {
      const curPrancha = getActiveSheetList().find(p => p.id === activePranchaId) || null;
      const cadernos = getAllSupportCadernosPrioritized(curPrancha);
      for (const cad of cadernos) {
        try {
          const idx = await indexSupportCaderno(cad, null, { silent });
          const afterHit = getCachedSupportInfo(norm);
          if (afterHit) return afterHit;
          let matchedPage = idx.has(norm) ? idx.get(norm) : null;
          if (!matchedPage) {
            for (const [k, p] of idx.entries()) {
              if (supportCodeLooseKey(k) === loose) {
                matchedPage = p;
                break;
              }
            }
          }
          if (matchedPage) {
            return {
              code: norm,
              cadernoId: cad.id,
              cadernoCode: cad.code,
              dhId: cad.dhId || activeDhId,
              page: matchedPage,
              numPages: cad.pages || 0,
              diameter: '',
              structure: [],
              fixation: [],
              environments: [],
              totalQty: 0,
              heightNote: ''
            };
          }
        } catch (err) {
          console.warn('ProjetosVistas: erro ao indexar caderno de suportes', cad.code, err);
        }
      }
      return null;
    })().finally(() => {
      supportLookupInFlight.delete(norm);
    });

    supportLookupInFlight.set(norm, job);
    return job;
  }

  async function openCadernoAtTag(cadernoId, tag) {
    const isSup = isAnySupportMode() || SUPPORT_TAG_FLEX_RE.test(String(tag || ''));
    SUPPORT_TAG_FLEX_RE.lastIndex = 0;
    activeMode = isSup ? 'cadernos-suporte' : 'cadernos';

    let targetCadernoId = cadernoId;
    let knownPage = null;

    if (isSup && tag) {
      const baseCode = normalizeSupportCode(String(tag).replace(/\s*#\d+$/, ''));
      const curPrancha = getActiveSheetList().find(p => p.id === activePranchaId) || null;
      const allSupCads = getAllSupportCadernosPrioritized(curPrancha);
      // Tenta resolver exatamente qual caderno + página contém este suporte
      let info = supportInfoCache.get(baseCode);
      if (!info) {
        renderShellBody(true);
        info = await lookupSupportInfoInCadernos(baseCode, { silent: false });
      }
      if (info?.cadernoId) {
        targetCadernoId = info.cadernoId;
        knownPage = info.page;
        if (info.dhId && info.dhId !== activeDhId) {
          activeDhId = info.dhId;
        }
      } else if (!targetCadernoId && allSupCads.length) {
        targetCadernoId = allSupCads[0].id;
      }
    }

    activeCadernoId = targetCadernoId;
    safeLocalSet('obraflow_proj_mode_v1', activeMode);
    renderShellBody(true);
    await loadCaderno(targetCadernoId, tag, knownPage);
  }

  async function loadCaderno(cadernoId, searchTag = null, knownPage = null) {
    let list = getCadernosList();
    let cad = list.find(c => c.id === cadernoId);
    if (!cad && isAnySupportMode()) {
      const allSup = getAllSupportCadernosPrioritized();
      cad = allSup.find(c => c.id === cadernoId) || list[0] || allSup[0];
    } else if (!cad) {
      const allSpool = getAllSpoolCadernosPrioritized();
      cad = allSpool.find(c => c.id === cadernoId) || list[0] || allSpool[0];
    }
    if (!cad) {
      renderEmptyCadernoState();
      return;
    }
    activeCadernoId = cad.id;
    renderCadernoSelector();

    const token = ++cadernoRenderToken;
    setBusy(`Abrindo ${cad.code}…`);
    try {
      const pdfjs = await ensurePdfJs();
      const doc = await loadPdfDocument(pdfjs, cad);
      if (token !== cadernoRenderToken) return;

      cadernoPdfDoc = doc;
      cadernoNumPages = doc.numPages;
      cadernoPageNum = 1;

      if (knownPage && knownPage >= 1 && knownPage <= doc.numPages) {
        cadernoPageNum = knownPage;
        const baseLabel = String(searchTag || '').replace(/\s*#\d+$/, '').trim();
        setStatusMsg(`${baseLabel || 'Ficha'} aberta direto na página ${knownPage} de ${cadernoNumPages} (${cad.code}).`);
      } else if (searchTag) {
        const pg = await findTagPageInCaderno(cad, doc, searchTag);
        if (token !== cadernoRenderToken) return;
        if (pg) {
          cadernoPageNum = pg;
          setStatusMsg(`TAG ${searchTag} localizada na página ${pg} de ${cadernoNumPages} (${cad.code}).`);
        } else {
          setStatusMsg(`TAG ${searchTag} não encontrada em ${cad.code}. Exibindo página 1.`);
        }
      }
      await renderCadernoPage(cad, token);
    } catch (e) {
      console.error('ProjetosVistas: erro ao abrir caderno', e);
      setStatusMsg('⚠ Erro ao abrir caderno: ' + (e.message || e));
    } finally {
      if (token === cadernoRenderToken) setBusy('');
    }
  }

  async function findTagPageInCaderno(cad, doc, tag) {
    const baseTag = String(tag || '').replace(/\s*#\d+$/, '').trim();
    const isSup = isAnySupportMode() || cad.kind === 'caderno-suporte';
    if (isSup) {
      const norm = normalizeSupportCode(baseTag);
      const index = await indexSupportCaderno(cad, doc, { silent: false });
      return index.get(norm) || null;
    }

    const key = cad.id + '::' + cad.file;
    let index = cadernoTagIndexCache.get(key);
    const norm = normalizeTag(baseTag);
    if (index && index.has(norm)) return index.get(norm);

    if (!index) {
      index = new Map();
      cadernoTagIndexCache.set(key, index);
    }
    cadernoIndexing = true;
    setBusy(`Localizando TAG ${baseTag} em ${doc.numPages} páginas…`);
    try {
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        const tc = await page.getTextContent();
        const fullText = (tc.items || []).map(i => i.str).join(' ');
        const matches = fullText.match(/\b\d{4}\b/g) || [];
        const isFichaPage = matches.length <= 12;
        for (const m of matches) {
          const n = parseInt(m, 10);
          if (n >= 2020 && n <= 2035) continue;
          if (!index.has(m) || isFichaPage) index.set(m, p);
        }
      }
    } finally {
      cadernoIndexing = false;
    }
    return index.get(norm) || null;
  }

  async function renderCadernoPage(cad, token = cadernoRenderToken) {
    if (!cadernoPdfDoc) return;
    const canvas = $('pvCadCanvas');
    if (!canvas) return;
    const page = await cadernoPdfDoc.getPage(cadernoPageNum);
    if (token !== cadernoRenderToken) return;

    const vp1 = page.getViewport({ scale: 1 });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const maxCanvasSide = 4096;
    const desiredScale = cadernoZoom * dpr;
    const cappedScale = Math.min(desiredScale, maxCanvasSide / Math.max(vp1.width, vp1.height));
    const vp = page.getViewport({ scale: cappedScale });
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    canvas.style.width = Math.round(vp1.width * cadernoZoom) + 'px';
    canvas.style.height = Math.round(vp1.height * cadernoZoom) + 'px';

    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    if (token !== cadernoRenderToken) return;

    const lbl = $('pvCadPageLbl');
    if (lbl) lbl.textContent = `Página ${cadernoPageNum} / ${cadernoNumPages}`;
    cadernoPageTags = [];
  }

  function renderCadernoSelector() {
    const sel = $('pvCadSelect');
    if (!sel) return;
    const list = getCadernosList();
    sel.innerHTML = list.map(c => {
      const suffix = (!c.customRenamed && c.area) ? ` — ${escHtml(c.area)}` : '';
      return `<option value="${escHtml(c.id)}" ${c.id === activeCadernoId ? 'selected' : ''}>📑 [${escHtml(c.pavimento)}] ${escHtml(c.code)}${suffix} (${c.pages || '?'} pág.)</option>`;
    }).join('');
    const hasDoc = Boolean(activeCadernoId && list.some(c => c.id === activeCadernoId));
    const renBtn = $('pvBtnRenameCad');
    if (renBtn) renBtn.hidden = !hasDoc;
    const prtPageBtn = $('pvBtnPrintCadPage');
    if (prtPageBtn) prtPageBtn.hidden = !hasDoc;
    const prtAllBtn = $('pvBtnPrintCadAll');
    if (prtAllBtn) prtAllBtn.hidden = !hasDoc;
    const dlBtn = $('pvBtnDownloadCad');
    if (dlBtn) dlBtn.hidden = !hasDoc;
    const appBtn = $('pvBtnAppendCad');
    if (appBtn) appBtn.hidden = !hasDoc;
    const delBtn = $('pvBtnDelCad');
    if (delBtn) delBtn.hidden = !hasDoc;
  }

  function renderCadernoPageTagsBar() {
    // Caderno é somente visualização/consulta; marcação de status fica nas Pranchas e na Lista de Spools.
    const bar = $('pvCadTagsBar');
    if (bar) bar.innerHTML = '';
  }

  function updateManagePdfsBadge() {
    const allDocs = getAllManagedDocs();
    const btn = $('pvManagePdfs');
    if (btn) btn.textContent = `📂 Meus PDFs (${allDocs.length})`;
    const supPrCount = getSuportesList().length;
    const baseSupCad = getAllManifestDocs(activeDhId).filter(d => d.kind === 'caderno-suporte');
    const baseSupCadCodes = new Set(baseSupCad.map(c => stripCopySuffix(c.code)));
    const supCadCount = baseSupCad.length + customDocs.filter(d => d.kind === 'caderno-suporte' && d.dhId === activeDhId && !baseSupCadCodes.has(stripCopySuffix(d.code))).length;
    const tabSup = document.querySelector('[data-pv-mode="suportes"]');
    if (tabSup) tabSup.textContent = supPrCount ? `🔩 Pranchas Suportes (${supPrCount})` : '🔩 Pranchas Suportes';
    const tabCadSup = document.querySelector('[data-pv-mode="cadernos-suporte"]');
    if (tabCadSup) tabCadSup.textContent = supCadCount ? `📋 Cadernos Suportes (${supCadCount})` : '📋 Cadernos Suportes';
  }

  function openManagePdfsModal() {
    let overlay = $('pvPdfsModal');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'pvPdfsModal';
      overlay.className = 'pv-pdfs-modal';
      $('pvShell')?.appendChild(overlay);
    }
    const kindLabels = {
      prancha: '📐 Prancha Tubos',
      caderno: '📑 Caderno Tubos',
      suporte: '🔩 Prancha Suportes',
      'caderno-suporte': '📋 Caderno Suportes'
    };
    const allDocs = getAllManagedDocs();
    const renderRows = () => {
      if (!allDocs.length) {
        return `<p class="pv-empty-note" style="padding:24px 8px;">Nenhum PDF cadastrado ainda. Use <b>📤 Subir PDF</b> para adicionar pranchas ou cadernos de qualquer DH.</p>`;
      }
      return allDocs.map(d => {
        const cloudBadge = d.isManifest
          ? '📦 Projeto fixo'
          : (d.storagePath ? '☁️ Na nuvem' : '📱 Só neste aparelho');
        return `
        <div class="pv-pdf-row" data-pdf-id="${escHtml(d.id)}">
          <div class="pv-pdf-info">
            <strong>${escHtml(d.code)}</strong>
            <small>${escHtml(d.dhCode || d.dhId)} · ${escHtml(d.pavimento || 'Térreo')} · ${cloudBadge}</small>
          </div>
          <select class="pv-pdf-kind-sel" data-pdf-kind="${escHtml(d.id)}" title="Alterar categoria do arquivo">
            ${Object.entries(kindLabels).map(([k, lbl]) => `<option value="${k}" ${d.kind === k ? 'selected' : ''}>${lbl}</option>`).join('')}
          </select>
          <button type="button" class="pv-btn small primary" data-pdf-open="${escHtml(d.id)}">Abrir</button>
          <button type="button" class="pv-btn small" data-pdf-rename="${escHtml(d.id)}" title="Editar nome do projeto">✏️ Renomear</button>
          <button type="button" class="pv-btn small" data-pdf-dl="${escHtml(d.id)}" title="Baixar arquivo PDF">⬇️ Baixar</button>
          <button type="button" class="pv-btn small" data-pdf-del="${escHtml(d.id)}" style="color:#b91c1c;border-color:#fca5a5;">🗑️ Excluir</button>
        </div>
      `;
      }).join('');
    };

    overlay.innerHTML = `
      <div class="pv-pdfs-box">
        <div class="pv-card-head" style="margin-bottom:10px;">
          <div>
            <h3 style="margin:0;font-size:15px;">📂 Meus Arquivos PDF (${allDocs.length})</h3>
            <small style="color:#64748b;">Renomeie projetos, baixe os PDFs, troque a aba (Tubos / Suportes / Cadernos), sincronize com a nuvem ou exclua qualquer arquivo.</small>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <button type="button" class="pv-btn small" id="pvPdfsDownloadAll" title="Baixar todos os arquivos PDF listados" ${!allDocs.length ? 'disabled' : ''}>⬇️ Baixar Todos</button>
            <button type="button" class="pv-btn small" id="pvPdfsSyncCloud" title="Enviar PDFs locais e baixar novos PDFs da nuvem">☁️ Sincronizar Nuvem</button>
            <button type="button" class="pv-card-x" id="pvPdfsClose" aria-label="Fechar">×</button>
          </div>
        </div>
        <div class="pv-pdfs-list">${renderRows()}</div>
      </div>
    `;
    overlay.hidden = false;

    const dlAllBtn = $('pvPdfsDownloadAll');
    if (dlAllBtn) {
      dlAllBtn.onclick = async () => {
        dlAllBtn.disabled = true;
        dlAllBtn.textContent = '⏳ Baixando…';
        try {
          await downloadAllProjectDocs(allDocs);
        } finally {
          if ($('pvPdfsDownloadAll')) {
            $('pvPdfsDownloadAll').disabled = !allDocs.length;
            $('pvPdfsDownloadAll').textContent = '⬇️ Baixar Todos';
          }
        }
      };
    }

    const syncModalBtn = $('pvPdfsSyncCloud');
    if (syncModalBtn) {
      syncModalBtn.onclick = async () => {
        syncModalBtn.disabled = true;
        syncModalBtn.textContent = '⏳ Sincronizando…';
        try {
          const res = await syncCustomDocsWithCloud({ silent: false });
          if (typeof toast === 'function' && !res?.added && !res?.updated && !res?.uploaded) {
            toast('☁️ Todos os PDFs já estão sincronizados com a nuvem!');
          }
          openManagePdfsModal();
        } finally {
          if ($('pvPdfsSyncCloud')) {
            $('pvPdfsSyncCloud').disabled = false;
            $('pvPdfsSyncCloud').textContent = '☁️ Sincronizar Nuvem';
          }
        }
      };
    }

    $('pvPdfsClose').onclick = () => { overlay.hidden = true; };
    overlay.onclick = ev => { if (ev.target === overlay) overlay.hidden = true; };
    overlay.querySelectorAll('[data-pdf-kind]').forEach(sel => {
      sel.onchange = async () => {
        const doc = customDocs.find(x => x.id === sel.dataset.pdfKind);
        if (doc) {
          doc.kind = sel.value;
          doc.area = (doc.kind === 'suporte' || doc.kind === 'caderno-suporte') ? 'Projeto de Suportes' : 'Enviado pelo usuário';
          doc.updatedAt = new Date().toISOString();
          await saveCustomDocToIdb(doc);
          pushCustomDocsIndexToCloud({ uploadPendingBinaries: true }).catch(() => { });
          updateManagePdfsBadge();
          renderPranchaSidebarList();
          renderCadernoSelector();
          if (typeof toast === 'function') toast(`"${doc.code}" movido para ${kindLabels[doc.kind]}!`);
          return;
        }
        const mDoc = getAllManifestDocs().find(x => x.id === sel.dataset.pdfKind);
        if (!mDoc) return;
        setDocKindOverride(mDoc.id, sel.value);
        pushCustomDocsIndexToCloud({ uploadPendingBinaries: false }).catch(() => { });
        updateManagePdfsBadge();
        renderPranchaSidebarList();
        renderCadernoSelector();
        if (typeof toast === 'function') toast(`"${mDoc.code}" movido para ${kindLabels[sel.value]}!`);
      };
    });
    overlay.querySelectorAll('[data-pdf-open]').forEach(btn => {
      btn.onclick = async () => {
        const doc = getAllManagedDocs().find(x => x.id === btn.dataset.pdfOpen);
        if (!doc) return;
        overlay.hidden = true;
        if (doc.dhId && doc.dhId !== activeDhId) {
          activeDhId = doc.dhId;
          safeLocalSet('obraflow_proj_dh_v1', activeDhId);
          if ($('pvDhSelect')) $('pvDhSelect').value = activeDhId;
        }
        if (doc.kind === 'caderno' || doc.kind === 'caderno-suporte') {
          activeMode = doc.kind === 'caderno-suporte' ? 'cadernos-suporte' : 'cadernos';
          activeCadernoId = doc.id;
          renderShellBody();
          await loadCaderno(doc.id);
        } else {
          activeMode = doc.kind === 'suporte' ? 'suportes' : 'pranchas';
          activePranchaId = doc.id;
          renderShellBody();
          await loadPrancha(doc.id);
        }
      };
    });
    overlay.querySelectorAll('[data-pdf-rename]').forEach(btn => {
      btn.onclick = async () => {
        const renamed = await renameProjectDoc(btn.dataset.pdfRename);
        if (renamed) openManagePdfsModal();
      };
    });
    overlay.querySelectorAll('[data-pdf-dl]').forEach(btn => {
      btn.onclick = async () => {
        await downloadProjectDocPdf(btn.dataset.pdfDl);
      };
    });
    overlay.querySelectorAll('[data-pdf-del]').forEach(btn => {
      btn.onclick = async () => {
        await deleteCustomDoc(btn.dataset.pdfDel);
        openManagePdfsModal();
      };
    });
  }

  /* ================= Upload, Categoria, Troca de Revisão e Exclusão de PDFs ================= */
  const PDFLIB_CDN = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
  let pdflibPromise = null;

  function ensurePdfLib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    if (pdflibPromise) return pdflibPromise;
    pdflibPromise = new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = PDFLIB_CDN;
      sc.async = true;
      sc.onload = () => window.PDFLib ? resolve(window.PDFLib) : reject(new Error('PDFLib não inicializou.'));
      sc.onerror = () => { pdflibPromise = null; reject(new Error('Não foi possível carregar pdf-lib (verifique a internet).')); };
      document.head.appendChild(sc);
    });
    return pdflibPromise;
  }

  async function appendPdfsToCaderno(docId, files) {
    if (!docId || !files || !files.length) return;
    const pdfFiles = Array.from(files).filter(f => f.name.toLowerCase().endsWith('.pdf'));
    if (!pdfFiles.length) {
      if (typeof toast === 'function') toast('Selecione ao menos um arquivo PDF válido.', true);
      return;
    }
    const list = getCadernosList();
    const cad = list.find(c => String(c.id) === String(docId))
      || customDocs.find(c => String(c.id) === String(docId))
      || getAllManifestDocs().find(c => String(c.id) === String(docId));
    if (!cad) {
      if (typeof toast === 'function') toast('Caderno não encontrado.', true);
      return;
    }

    setBusy(`Juntando ${pdfFiles.length} PDF(s) em ${cad.code}…`);
    try {
      const PDFLib = await ensurePdfLib();
      const baseBytes = await getDocPdfBytes(cad);
      const mergedDoc = await PDFLib.PDFDocument.load(baseBytes, { ignoreEncryption: true });
      const prevPages = mergedDoc.getPageCount();
      let addedPages = 0;

      for (const f of pdfFiles) {
        const addBuf = await f.arrayBuffer();
        const addDoc = await PDFLib.PDFDocument.load(addBuf, { ignoreEncryption: true });
        const copied = await mergedDoc.copyPages(addDoc, addDoc.getPageIndices());
        copied.forEach(pg => mergedDoc.addPage(pg));
        addedPages += copied.length;
      }

      const finalBytes = await mergedDoc.save();
      const finalBuf = finalBytes.buffer.slice(finalBytes.byteOffset, finalBytes.byteOffset + finalBytes.byteLength);
      const totalPages = mergedDoc.getPageCount();
      const now = new Date().toISOString();

      const customDoc = customDocs.find(d => String(d.id) === String(docId));
      if (customDoc) {
        customDoc.arrayBuffer = finalBuf;
        customDoc.pages = totalPages;
        customDoc.updatedAt = now;
        await saveCustomDocToIdb(customDoc);
        uploadCustomPdfToCloud(customDoc).then(() => pushCustomDocsIndexToCloud({ uploadPendingBinaries: false })).catch(() => { });
      } else {
        const ov = {
          id: 'rev-override-' + docId,
          isRevOverride: true,
          targetId: String(docId),
          arrayBuffer: finalBuf,
          file: cad.file || (cad.code + '.pdf'),
          pages: totalPages,
          rev: 'Atualizado',
          updatedAt: now
        };
        revOverrides.set(String(docId), ov);
        await saveCustomDocToIdb(ov);
        uploadCustomPdfToCloud(ov).then(() => pushCustomDocsIndexToCloud({ uploadPendingBinaries: false })).catch(() => { });
      }

      // Limpa caches de indexação e miniaturas para reconhecer imediatamente os novos suportes/spools anexados
      clearSpoolCadernoCaches();
      supportInfoCache.clear();
      supportCadernoIndexedKeys.clear();
      supportLookupInFlight.clear();
      cadernoTagIndexCache.clear();
      tagPreviewImgCache.clear();
      tagPreviewPdfCache.forEach(d => { try { if (d !== cadernoPdfDoc) d.destroy?.(); } catch (_) { } });
      tagPreviewPdfCache.clear();

      await loadCaderno(docId, null, prevPages + 1);
      renderCadernoSelector();
      if (typeof toast === 'function') {
        toast(`✅ ${addedPages} página(s) anexada(s) em "${cad.code}" (agora com ${totalPages} pág.) e sincronizada(s) na nuvem!`);
      }
    } catch (err) {
      console.error('ProjetosVistas: erro ao anexar PDF no caderno:', err);
      if (typeof toast === 'function') toast('Não foi possível anexar o PDF: ' + (err?.message || err), true);
    } finally {
      setBusy('');
    }
  }

  async function replaceDocRevision(docId, file) {
    if (!docId || !file) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      if (typeof toast === 'function') toast('Selecione um arquivo PDF válido.', true);
      return;
    }
    const buf = await file.arrayBuffer();
    const revMatch = file.name.match(/\b(R\d{2})\b/i) || file.name.match(/rev[\s._-]*(\d+)/i);
    const revLabel = revMatch ? (revMatch[1].toUpperCase().startsWith('R') ? revMatch[1].toUpperCase() : 'R' + revMatch[1].padStart(2, '0')) : 'Rev. Atualizada';
    const customDoc = customDocs.find(d => d.id === docId);
    if (customDoc) {
      customDoc.arrayBuffer = buf;
      customDoc.file = file.name;
      customDoc.rev = revLabel;
      customDoc.updatedAt = new Date().toISOString();
      await saveCustomDocToIdb(customDoc);
      uploadCustomPdfToCloud(customDoc).then(() => pushCustomDocsIndexToCloud({ uploadPendingBinaries: false })).catch(() => { });
    } else {
      const ov = {
        id: 'rev-override-' + docId,
        isRevOverride: true,
        targetId: String(docId),
        arrayBuffer: buf,
        file: file.name,
        rev: revLabel,
        updatedAt: new Date().toISOString()
      };
      revOverrides.set(String(docId), ov);
      await saveCustomDocToIdb(ov);
      uploadCustomPdfToCloud(ov).then(() => pushCustomDocsIndexToCloud({ uploadPendingBinaries: false })).catch(() => { });
    }
    clearSpoolCadernoCaches();
    await loadPrancha(docId);
    if (typeof toast === 'function') {
      toast(`✅ Revisão atualizada (${file.name})! Todas as suas marcações e status foram preservados.`);
    }
    const targetDoc = customDoc || getAllManifestDocs().find(d => String(d.id) === String(docId));
    if (targetDoc && (targetDoc.kind === 'prancha' || targetDoc.kind === 'caderno')) {
      importSpoolsFromDocs([targetDoc], msg => setStatusMsg(msg)).then(res => {
        if (res && (res.added > 0 || res.updated > 0)) {
          const keptMsg = res.preserved > 0 ? ` (${res.preserved} já cadastrados mantiveram o status)` : '';
          setStatusMsg(`✅ Revisão lida: ${res.added} novo(s) spool(s) cadastrado(s) automaticamente${keptMsg}!`);
          if (typeof toast === 'function') {
            toast(`✅ ${res.added} novo(s) spool(s) da nova revisão cadastrado(s) automaticamente${keptMsg}!`);
          }
        }
      }).catch(err => console.warn('Auto-cadastro de spools após troca de revisão:', err));
    }
  }

  async function toggleCustomDocCategory(docId) {
    const customDoc = customDocs.find(d => d.id === docId);
    const doc = customDoc || getAllManifestDocs().find(d => d.id === docId);
    if (!doc) return;
    const newKind = (doc.kind === 'suporte') ? 'prancha' : 'suporte';
    if (customDoc) {
      customDoc.kind = newKind;
      customDoc.updatedAt = new Date().toISOString();
      await saveCustomDocToIdb(customDoc);
    } else {
      setDocKindOverride(docId, newKind);
    }
    pushCustomDocsIndexToCloud({ uploadPendingBinaries: true }).catch(() => { });
    updateManagePdfsBadge();
    activeMode = newKind === 'suporte' ? 'suportes' : 'pranchas';
    safeLocalSet('obraflow_proj_mode_v1', activeMode);
    activePranchaId = doc.id;
    renderShellBody();
    if (typeof toast === 'function') {
      toast(`"${doc.code}" movido para a aba ${newKind === 'suporte' ? '🔩 Pranchas Suportes' : '📐 Pranchas Tubos'}!`);
    }
  }

  async function renameProjectDoc(docId) {
    if (!docId) return false;
    const customDoc = customDocs.find(d => String(d.id) === String(docId));
    const mDoc = !customDoc ? getAllManifestDocs().find(d => String(d.id) === String(docId)) : null;
    const doc = customDoc || mDoc;
    if (!doc) return false;

    const currentName = String(doc.code || doc.title || '').trim();
    const rawNewName = prompt('Digite o novo nome do projeto:', currentName);
    if (rawNewName === null) return false;
    const newName = String(rawNewName).trim();
    if (!newName) {
      if (typeof toast === 'function') toast('O nome do projeto não pode ficar em branco.', true);
      return false;
    }
    if (newName === currentName && doc.customRenamed) return false;

    if (customDoc) {
      customDoc.code = newName;
      customDoc.title = newName;
      customDoc.customRenamed = true;
      customDoc.updatedAt = new Date().toISOString();
      await saveCustomDocToIdb(customDoc);
      pushCustomDocsIndexToCloud({ uploadPendingBinaries: true }).catch(() => { });
    } else {
      setDocNameOverride(doc.id, newName);
      pushCustomDocsIndexToCloud({ uploadPendingBinaries: false }).catch(() => { });
    }

    updateManagePdfsBadge();
    renderPranchaSidebarList();
    renderCadernoSelector();
    if (typeof toast === 'function') toast(`✏️ Projeto renomeado para "${newName}"!`);
    return true;
  }

  function sanitizePdfFilename(rawName) {
    const clean = String(rawName || 'projeto')
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
      .replace(/\.pdf$/i, '')
      .trim();
    return `${clean || 'projeto'}.pdf`;
  }

  async function downloadProjectDocPdf(docId, { silent = false } = {}) {
    const doc = getAllManagedDocs().find(d => String(d.id) === String(docId));
    if (!doc) {
      if (!silent && typeof toast === 'function') toast('Arquivo PDF não encontrado.', true);
      return false;
    }
    if (!silent) setBusy(`Preparando download de ${doc.code || 'PDF'}…`);
    try {
      const bytes = await getDocPdfBytes(doc);
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const filename = sanitizePdfFilename(doc.code || doc.title || doc.file || doc.id);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(url);
      }, 1500);
      if (!silent && typeof toast === 'function') toast(`⬇️ Baixando "${filename}"…`);
      return true;
    } catch (err) {
      console.error('ProjetosVistas: erro ao baixar PDF:', err);
      if (!silent && typeof toast === 'function') {
        toast(`Erro ao baixar PDF: ${err?.message || 'falha desconhecida'}`, true);
      }
      return false;
    } finally {
      if (!silent) setBusy('');
    }
  }

  let activePrintFrame = null;
  let activePrintBlobUrls = [];

  function cleanupPrintResources() {
    if (activePrintFrame) {
      try { activePrintFrame.remove(); } catch { }
      activePrintFrame = null;
    }
    while (activePrintBlobUrls.length) {
      const u = activePrintBlobUrls.pop();
      try { URL.revokeObjectURL(u); } catch { }
    }
  }

  async function renderPdfDocPageToHighResCanvas(pdfDoc, pageNum, targetLongSide = 2600, maxSide = 3200) {
    const safePage = Math.max(1, Math.min(parseInt(pageNum, 10) || 1, pdfDoc.numPages || 1));
    const page = await pdfDoc.getPage(safePage);
    const vp1 = page.getViewport({ scale: 1 });
    const isLandscape = vp1.width > vp1.height;
    const longest = Math.max(vp1.width, vp1.height, 1);
    const scale = Math.min(3.5, Math.max(2, Math.min(targetLongSide / longest, maxSide / longest)));
    const vp = page.getViewport({ scale });

    const offCanvas = document.createElement('canvas');
    offCanvas.width = Math.round(vp.width);
    offCanvas.height = Math.round(vp.height);
    const ctx = offCanvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, offCanvas.width, offCanvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return { canvas: offCanvas, isLandscape, pageNum: safePage, numPages: pdfDoc.numPages || 1 };
  }

  async function printPdfDocPage(pdfDoc, pageNum, docTitle = 'Página') {
    if (!pdfDoc) {
      if (typeof toast === 'function') toast('Nenhuma página aberta para imprimir.', true);
      return false;
    }
    const safePage = Math.max(1, Math.min(parseInt(pageNum, 10) || 1, pdfDoc.numPages || 1));
    setBusy(`Preparando página ${safePage} para impressão…`);
    try {
      const { canvas: offCanvas, isLandscape, numPages } = await renderPdfDocPageToHighResCanvas(pdfDoc, safePage);
      const blob = await new Promise(resolve => offCanvas.toBlob(resolve, 'image/png'));
      cleanupPrintResources();
      let imgSrc = '';
      if (blob) {
        imgSrc = URL.createObjectURL(blob);
        activePrintBlobUrls.push(imgSrc);
      } else {
        imgSrc = offCanvas.toDataURL('image/png');
      }
      offCanvas.width = 1;
      offCanvas.height = 1;

      const frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;';
      document.body.appendChild(frame);
      activePrintFrame = frame;

      const fdoc = frame.contentDocument || frame.contentWindow?.document;
      if (!fdoc) throw new Error('Não foi possível preparar o quadro de impressão.');
      fdoc.open();
      fdoc.write(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <title>${escHtml(docTitle)}</title>
  <style>
    @page { size: ${isLandscape ? 'landscape' : 'portrait'}; margin: 6mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    img {
      max-width: 100%;
      max-height: 100vh;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
    }
    @media print {
      html, body { width: 100%; height: 100%; overflow: hidden; }
      img { max-width: 100%; max-height: 100%; page-break-inside: avoid; break-inside: avoid; }
    }
  </style>
</head>
<body>
  <img id="pvPrintPageImg" src="${imgSrc}" alt="">
</body>
</html>`);
      fdoc.close();

      await new Promise((resolve) => {
        const img = fdoc.getElementById('pvPrintPageImg');
        if (!img || img.complete) return resolve();
        img.onload = () => resolve();
        img.onerror = () => resolve();
        setTimeout(resolve, 2500);
      });

      setBusy('');
      if (typeof toast === 'function') {
        toast(`🖨️ Abrindo impressão da página ${safePage} de ${numPages || '?'}…`);
      }
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      return true;
    } catch (err) {
      console.error('ProjetosVistas: erro ao imprimir página:', err);
      setBusy('');
      if (typeof toast === 'function') {
        toast(`Erro ao imprimir página: ${err?.message || 'falha desconhecida'}`, true);
      }
      return false;
    }
  }

  async function printCadernoCurrentPage() {
    if (!cadernoPdfDoc) {
      if (typeof toast === 'function') toast('Nenhuma página aberta para imprimir.', true);
      return false;
    }
    const cad = getCadernosList().find(c => c.id === activeCadernoId)
      || getAllManagedDocs().find(d => String(d.id) === String(activeCadernoId));
    const pageNum = Math.max(1, Math.min(cadernoPageNum || 1, cadernoNumPages || 1));
    return printPdfDocPage(cadernoPdfDoc, pageNum, `${cad?.code || 'Caderno'} - Página ${pageNum}`);
  }

  async function printCadernoPageByDoc(cad, pageNum, docTitle = '') {
    if (!cad) {
      if (typeof toast === 'function') toast('Caderno não encontrado para impressão.', true);
      return false;
    }
    setBusy(`Carregando página ${pageNum} de ${cad.code || 'caderno'}…`);
    try {
      const pdfDoc = await getPreviewPdfDoc(cad);
      if (!pdfDoc) throw new Error('Arquivo PDF indisponível.');
      return await printPdfDocPage(pdfDoc, pageNum, docTitle || `${cad.code || 'Caderno'} - Página ${pageNum}`);
    } catch (err) {
      console.error('ProjetosVistas: erro ao imprimir página do caderno:', err);
      setBusy('');
      if (typeof toast === 'function') {
        toast(`Erro ao imprimir página: ${err?.message || 'falha desconhecida'}`, true);
      }
      return false;
    }
  }

  async function downloadCadernoPagePdf(cad, pageNum, rawName = '') {
    if (!cad) {
      if (typeof toast === 'function') toast('Caderno não encontrado para download.', true);
      return false;
    }
    const safePage = Math.max(1, parseInt(pageNum, 10) || 1);
    setBusy(`Gerando PDF da página ${safePage}…`);
    try {
      const pdfDoc = await getPreviewPdfDoc(cad);
      if (!pdfDoc) throw new Error('Arquivo PDF indisponível.');
      const { canvas: offCanvas } = await renderPdfDocPageToHighResCanvas(pdfDoc, safePage);
      const jpegBytes = await canvasToJpegBytes(offCanvas, 0.93);
      const pdfBlob = buildSingleImagePdfBlob(jpegBytes, offCanvas.width, offCanvas.height);
      offCanvas.width = 1;
      offCanvas.height = 1;

      const filename = sanitizePdfFilename(rawName || `${cad.code || 'Caderno'}_Pag_${safePage}`);
      const url = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(url);
      }, 2000);
      if (typeof toast === 'function') toast(`⬇️ Baixando "${filename}"…`);
      return true;
    } catch (err) {
      console.error('ProjetosVistas: erro ao baixar página em PDF:', err);
      if (typeof toast === 'function') {
        toast(`Erro ao baixar página: ${err?.message || 'falha desconhecida'}`, true);
      }
      return false;
    } finally {
      setBusy('');
    }
  }

  async function printProjectDocPdf(docId) {
    const doc = getAllManagedDocs().find(d => String(d.id) === String(docId));
    if (!doc) {
      if (typeof toast === 'function') toast('Arquivo PDF não encontrado.', true);
      return false;
    }
    setBusy(`Preparando PDF completo de ${doc.code || 'arquivo'} para impressão…`);
    try {
      const bytes = await getDocPdfBytes(doc);
      const blob = new Blob([bytes], { type: 'application/pdf' });
      cleanupPrintResources();
      const url = URL.createObjectURL(blob);
      activePrintBlobUrls.push(url);

      const frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;';
      activePrintFrame = frame;

      let triggered = false;
      const triggerPrint = () => {
        if (triggered) return;
        triggered = true;
        setBusy('');
        if (typeof toast === 'function') {
          toast(`🖨️ Abrindo impressão do arquivo completo (${doc.code || 'PDF'})…`);
        }
        setTimeout(() => {
          try {
            frame.contentWindow?.focus();
            frame.contentWindow?.print();
          } catch (e) {
            console.warn('ProjetosVistas: fallback abrindo PDF em nova aba para impressão:', e);
            window.open(url, '_blank', 'noopener');
          }
        }, 350);
      };

      frame.onload = triggerPrint;
      frame.onerror = () => {
        if (triggered) return;
        triggered = true;
        setBusy('');
        window.open(url, '_blank', 'noopener');
      };
      frame.src = url;
      document.body.appendChild(frame);

      setTimeout(() => {
        if (!triggered) {
          triggered = true;
          setBusy('');
          try {
            frame.contentWindow?.focus();
            frame.contentWindow?.print();
          } catch {
            window.open(url, '_blank', 'noopener');
          }
        }
      }, 4500);
      return true;
    } catch (err) {
      console.error('ProjetosVistas: erro ao imprimir PDF:', err);
      setBusy('');
      if (typeof toast === 'function') {
        toast(`Erro ao imprimir PDF: ${err?.message || 'falha desconhecida'}`, true);
      }
      return false;
    }
  }

  async function downloadAllProjectDocs(docsList = null) {
    const docs = Array.isArray(docsList) ? docsList : getAllManagedDocs();
    if (!docs.length) {
      if (typeof toast === 'function') toast('Nenhum arquivo PDF disponível para baixar.', true);
      return;
    }
    if (docs.length > 3 && !confirm(`Deseja baixar todos os ${docs.length} arquivos PDF?`)) return;
    let okCount = 0;
    let failCount = 0;
    for (let i = 0; i < docs.length; i++) {
      const d = docs[i];
      setBusy(`Baixando arquivo ${i + 1} de ${docs.length}: ${d.code || 'PDF'}…`);
      const ok = await downloadProjectDocPdf(d.id, { silent: true });
      if (ok) okCount++;
      else failCount++;
      if (i < docs.length - 1) {
        await new Promise(r => setTimeout(r, 450));
      }
    }
    setBusy('');
    if (typeof toast === 'function') {
      if (failCount === 0) toast(`⬇️ ${okCount} arquivo(s) PDF baixado(s) com sucesso!`);
      else toast(`⬇️ ${okCount} baixado(s), ${failCount} falha(s). Verifique sua conexão.`, failCount > 0 && okCount === 0);
    }
  }

  async function deleteCustomDoc(docId) {
    const idx = customDocs.findIndex(d => d.id === docId);
    const mDoc = idx < 0 ? getAllManifestDocs().find(d => d.id === docId) : null;
    const doc = idx >= 0 ? customDocs[idx] : mDoc;
    if (!doc) return;
    if (!confirm(`Excluir o arquivo "${doc.code}" (${doc.dhCode || getActiveDhCode()})?`)) return;
    if (idx >= 0) {
      const removed = customDocs.splice(idx, 1)[0];
      addDeletedCustomDocId(docId);
      await deleteCustomDocFromIdb(docId);
      removeCustomPdfFromCloud(removed).catch(() => { });
    } else {
      hideDocId(docId);
    }
    pushCustomDocsIndexToCloud({ uploadPendingBinaries: false }).catch(() => { });
    clearSpoolCadernoCaches();
    updateManagePdfsBadge();
    if (doc.kind === 'caderno' || doc.kind === 'caderno-suporte') {
      activeCadernoId = null;
      const list = getCadernosList();
      if (list.length) await loadCaderno(list[0].id);
      else {
        renderCadernoSelector();
        renderEmptyCadernoState();
      }
    } else {
      activePranchaId = null;
      const list = getActiveSheetList();
      if (list.length) await loadPrancha(list[0].id);
      else {
        renderPranchaSidebarList();
        renderEmptyPranchaState();
      }
    }
    if (typeof toast === 'function') toast(`Arquivo "${doc.code}" excluído.`);
  }

  async function handleCustomPdfUpload(files) {
    if (!files || !files.length) return;
    const arr = Array.from(files).filter(f => f.name.toLowerCase().endsWith('.pdf'));
    if (!arr.length) return;

    // Detecta o DH automaticamente pelo nome do arquivo (ex.: DH04, -1.04, -3.05, DH 07) e permite confirmar/trocar
    const detected = detectDhFromFilename(arr[0].name);
    const chosenRaw = prompt(
      `Para qual DH deseja vincular ${arr.length} PDF(s)?\n(Detectado pelo nome "${arr[0].name}": ${detected.dhCode})\nDigite ex: DH 01, DH 04, DH 05, DH 07...`,
      detected.dhCode
    );
    if (chosenRaw === null) return;
    const targetDh = parseUserDhInput(chosenRaw) || detected;
    ensureDhInCatalog(targetDh.id, targetDh.dhCode);
    activeDhId = targetDh.id;
    safeLocalSet('obraflow_proj_dh_v1', activeDhId);
    if ($('pvDhSelect')) $('pvDhSelect').value = activeDhId;

    let lastAdded = null;
    const uploadedSpoolDocs = [];
    const uploadedSupportDocs = [];
    const pdfjs = await ensurePdfJs().catch(() => null);
    for (const file of arr) {
      const buf = await file.arrayBuffer();
      const baseName = file.name.replace(/\.pdf$/i, '');
      // Lê número real de páginas do PDF (> 1 página = Caderno de Fabricação!)
      let numPages = 1;
      if (pdfjs) {
        try {
          const tmpDoc = await pdfjs.getDocument({ data: buf.slice(0) }).promise;
          numPages = tmpDoc.numPages || 1;
          try { await tmpDoc.destroy(); } catch (_) { }
        } catch (_) { }
      }
      const nameHasSup = /suport|sup[-_ ]|fixa[cç]|hanger|apoio/i.test(baseName);
      const isDfSup = /^DF-SUP/i.test(baseName);
      const isDeSup = /^DE-SUP/i.test(baseName);
      const isMultiPage = numPages > 1;
      let kind = 'prancha';
      if (isDfSup || (nameHasSup && isMultiPage) || (isSupportCadernoMode() && !isDeSup)) {
        kind = 'caderno-suporte';
      } else if (isDeSup || isSupportMode() || nameHasSup) {
        kind = 'suporte';
      } else if (isMultiPage || /(?:^|[-_\s])021[1-46](?:[-_.\s]|$)|caderno/i.test(baseName) || (activeMode === 'cadernos' && !/0215/i.test(baseName))) {
        kind = 'caderno';
      }
      const docObj = {
        id: 'custom-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        dhId: targetDh.id,
        dhCode: targetDh.dhCode,
        kind,
        code: baseName,
        rev: 'Upload',
        pages: numPages,
        pavimento: /3\.0|cobert/i.test(baseName) ? 'Cobertura' : 'Térreo',
        area: kind === 'caderno-suporte' ? 'Caderno de Suportes' : (kind === 'suporte' ? 'Prancha de Suportes' : 'Enviado pelo usuário'),
        title: baseName,
        arrayBuffer: buf,
        file: file.name,
        tagRanges: null,
        vistas: [{ id: 'geral', label: 'Prancha Completa', box: [0, 0, 1, 1] }]
      };
      customDocs.push(docObj);
      await saveCustomDocToIdb(docObj);
      clearSpoolCadernoCaches();
      if (kind === 'caderno-suporte' || kind === 'suporte') uploadedSupportDocs.push(docObj);
      else uploadedSpoolDocs.push(docObj);
      lastAdded = docObj;
    }
    // Sincroniza os PDFs recém-enviados com o Supabase para ficarem disponíveis no tablet e outros aparelhos
    if (navigator.onLine !== false) {
      pushCustomDocsIndexToCloud({ uploadPendingBinaries: true }).then(ok => {
        if (ok && typeof setStatusMsg === 'function') {
          setStatusMsg('☁️ PDF(s) sincronizado(s) na nuvem! Já disponíveis no tablet e em outros aparelhos.');
        }
      }).catch(() => { });
    }
    updateManagePdfsBadge();
    if (!lastAdded) return;
    if (lastAdded.kind === 'caderno' || lastAdded.kind === 'caderno-suporte') {
      activeMode = lastAdded.kind === 'caderno-suporte' ? 'cadernos-suporte' : 'cadernos';
      activeCadernoId = lastAdded.id;
      renderShellBody();
      await loadCaderno(lastAdded.id);
    } else if (lastAdded.kind === 'suporte') {
      activeMode = 'suportes';
      activePranchaId = lastAdded.id;
      renderShellBody();
      await loadPrancha(lastAdded.id);
    } else {
      activeMode = 'pranchas';
      activePranchaId = lastAdded.id;
      renderShellBody();
      await loadPrancha(lastAdded.id);
    }
    const destLabels = { prancha: '📐 Pranchas Tubos', caderno: '📑 Cadernos Tubos', suporte: '🔩 Pranchas Suportes', 'caderno-suporte': '📋 Cadernos Suportes' };
    if (typeof toast === 'function') toast(`${arr.length} PDF(s) salvo(s) em ${targetDh.dhCode} → ${destLabels[lastAdded.kind]}!`);

    // Se subiu caderno ou prancha de suportes, cadastra automaticamente todos os suportes no controle
    if (uploadedSupportDocs.length > 0) {
      importAllProjectSupports(msg => setStatusMsg(msg)).then(res => {
        if (res && res.added > 0) {
          setStatusMsg(`✅ ${res.added} suportes (${res.totalTypes} tipos) cadastrados automaticamente no Controle de Suportes!`);
          if (typeof toast === 'function') {
            toast(`✅ ${res.added} suportes (${res.totalTypes} tipos) cadastrados automaticamente! Agora é só alterar o status.`);
          }
        }
      }).catch(err => console.warn('Auto-cadastro de suportes após upload:', err));
    }

    // Se subiu caderno ou prancha de spools, lê e cadastra automaticamente os spools sem apagar status já existentes
    if (uploadedSpoolDocs.length > 0) {
      importSpoolsFromDocs(uploadedSpoolDocs, msg => setStatusMsg(msg)).then(res => {
        const syncedSet = loadSyncedSpoolDocIds();
        uploadedSpoolDocs.forEach(d => syncedSet.add(d.id));
        saveSyncedSpoolDocIds(syncedSet);
        if (res && (res.added > 0 || res.updated > 0)) {
          const keptMsg = res.preserved > 0 ? ` (${res.preserved} já cadastrados mantiveram o status)` : '';
          setStatusMsg(`✅ ${res.added} spool(s) cadastrado(s) automaticamente do projeto${keptMsg}!`);
          if (typeof toast === 'function') {
            toast(`✅ ${res.added} spool(s) cadastrado(s) automaticamente do projeto${keptMsg}!`);
          }
        } else if (res && res.preserved > 0) {
          setStatusMsg(`✅ Projeto lido: todos os ${res.preserved} spools já estavam cadastrados (status preservados).`);
        }
      }).catch(err => console.warn('Auto-cadastro de spools após upload:', err));
    }
  }

  /* ================= Exportar Planta Pintada (PNG) & Relatório Executivo (PDF / Excel) ================= */
  function collectPranchaReportRows() {
    const isSup = isSupportMode();
    const hasFilter = pranchaStatusFilter !== 'all' || pranchaKindFilter !== 'all';
    const term = pranchaTagSearch.trim().toLowerCase();
    const uniqueMap = new Map();
    for (const t of pranchaTags) {
      if (!uniqueMap.has(t.tag)) uniqueMap.set(t.tag, t.tag);
    }
    const allRows = [];
    const visibleRows = [];
    const kpis = {
      total: 0, 'installed-today': 0, installed: 0, received: 0,
      'not-started': 0, rejected: 0, returned: 0, unregistered: 0
    };

    for (const tag of uniqueMap.keys()) {
      const sp = findSpoolByTag(tag);
      const stKey = getVisualStatusKey(sp);
      const visible = (!hasFilter || (matchesStatusFilter(stKey) && tagMatchesKindFilter(tag)))
        && (!term || tag.toLowerCase().includes(term));
      const geom = isSup
        ? (sp?.supportType === 'movable' ? 'Móvel' : 'Fixo')
        : (isValveTagCode(tag) ? 'Válvula' : (getSpoolGeomKind(tag) === 'derivation' ? 'Derivação' : 'Reto'));
      const row = {
        tag,
        sp,
        stKey,
        stMeta: STATUS_META[stKey] || STATUS_META['not-started'],
        typeLabel: geom,
        diameter: sp?.diameter || '—',
        sector: sp?.sectorName || sp?.area || '—',
        date: extractDateYmd(sp?.installedDate || sp?.statusDate || sp?.updatedAt) || '—',
        by: sp?.statusBy || sp?.installedBy || '—',
        notes: getTagObservationText(tag, sp) || sp?.statusReason || sp?.notes || '—'
      };
      allRows.push(row);
      if (visible) {
        visibleRows.push(row);
        kpis.total++;
        if (kpis[stKey] !== undefined) kpis[stKey]++;
      }
    }
    visibleRows.sort((a, b) => a.tag.localeCompare(b.tag, 'pt-BR', { numeric: true }));
    const totalInstalled = kpis.installed + kpis['installed-today'];
    const pctInstalled = kpis.total ? Math.round((totalInstalled / kpis.total) * 100) : 0;
    return { allRows, visibleRows, kpis, totalInstalled, pctInstalled };
  }

  function getActivePranchaFilterSummary() {
    const parts = [];
    if (pranchaKindFilter === 'straight') parts.push('Só Retos');
    else if (pranchaKindFilter === 'derivation') parts.push('Só Derivações / Curvas');
    else if (pranchaKindFilter === 'spools') parts.push('Só Tubos / Spools');
    else if (pranchaKindFilter === 'cavalete') parts.push('Só Cavaletes / Regiões');
    if (pranchaStatusFilter !== 'all') {
      const meta = STATUS_META[pranchaStatusFilter];
      parts.push(meta ? meta.label : pranchaStatusFilter);
    }
    if (pranchaTagSearch.trim()) parts.push(`Busca: "${pranchaTagSearch.trim()}"`);
    return parts.length ? parts.join(' · ') : 'Todos os itens da prancha';
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  async function renderPaintedPranchaCanvas(options = {}) {
    const maxWidth = options.maxWidth || 3200;
    const includeHeaderFooter = options.includeHeaderFooter !== false;
    const curPrancha = getCurrentPranchaObj();
    const copy = getActiveCopy();
    const dhCode = copy?.sourceType === 'upload' ? 'PDF Avulso' : getActiveDhCode();
    const baseCanvas = $('pvCanvas');
    if (!pranchaPdfPage && (!baseCanvas || !baseCanvas.width)) return null;

    let sheetW = baseCanvas?.width || pranchaBaseW || 1600;
    let sheetH = baseCanvas?.height || pranchaBaseH || 1100;
    const sheetCanvas = document.createElement('canvas');

    if (pranchaPdfPage) {
      const isTouch = isTouchOrTabletDevice();
      const vp1 = pranchaPdfPage.getViewport({ scale: 1 });
      const baseArea = Math.max(1, vp1.width * vp1.height);
      const maxPixels = options.maxPixels || (isTouch ? 14000000 : 32000000);
      const maxScaleByPixels = Math.sqrt(maxPixels / baseArea);
      const maxScaleByWidth = maxWidth / Math.max(1, vp1.width);
      const scale = Math.max(1.5, Math.min(6, maxScaleByWidth, maxScaleByPixels));
      const vp = pranchaPdfPage.getViewport({ scale });
      sheetW = Math.round(vp.width);
      sheetH = Math.round(vp.height);
      sheetCanvas.width = sheetW;
      sheetCanvas.height = sheetH;
      const sctx = sheetCanvas.getContext('2d', { alpha: false });
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.fillStyle = '#ffffff';
      sctx.fillRect(0, 0, sheetW, sheetH);
      await pranchaPdfPage.render({ canvasContext: sctx, viewport: vp }).promise;
    } else {
      sheetCanvas.width = sheetW;
      sheetCanvas.height = sheetH;
      const sctx = sheetCanvas.getContext('2d', { alpha: false });
      sctx.drawImage(baseCanvas, 0, 0);
    }

    const ctx = sheetCanvas.getContext('2d');
    const scaleFactor = sheetW / Math.max(1, pranchaBaseW || sheetW);
    const hasFilter = pranchaStatusFilter !== 'all' || pranchaKindFilter !== 'all';

    // 1) Desenha marcações pintadas (tubos & regiões/cavaletes) respeitando filtros ativos
    const markups = getActivePranchaMarkups();
    const textMarkupsToDraw = [];
    for (const m of markups) {
      if (m.kind === 'text' && String(m.text || '').trim()) {
        textMarkupsToDraw.push(m);
        continue;
      }
      const stKey = getMarkupVisualStatusKey(m);
      if (!matchesStatusFilter(stKey) || !matchesKindFilter(m)) continue;
      const st = STATUS_META[stKey] || STATUS_META['not-started'];
      const strokeW = Math.max(0.8, Math.min(10, (m.thickness || 1.4))) * scaleFactor;
      if (m.kind === 'pipe' && Array.isArray(m.points) && m.points.length >= 2) {
        ctx.save();
        ctx.globalAlpha = 0.72;
        ctx.strokeStyle = st.stroke;
        ctx.lineWidth = strokeW;
        ctx.lineCap = 'butt';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        m.points.forEach(([xp, yp], idx) => {
          const px = xp * sheetW;
          const py = yp * sheetH;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.restore();
      } else if (m.kind === 'region' && Array.isArray(m.rect) && m.rect.length === 4) {
        const [rx, ry, rw, rh] = m.rect;
        const x = rx * sheetW, y = ry * sheetH, w = rw * sheetW, h = rh * sheetH;
        const borderW = Math.max(1, Math.min(3.5, Math.min(w, h) * 0.035));
        ctx.save();
        ctx.fillStyle = st.stroke;
        ctx.globalAlpha = 0.24;
        drawRoundedRect(ctx, x, y, w, h, Math.max(2, borderW * 1.5));
        ctx.fill();
        ctx.globalAlpha = 0.95;
        ctx.strokeStyle = st.stroke;
        ctx.lineWidth = borderW;
        ctx.setLineDash([borderW * 2.5, borderW * 1.4]);
        ctx.stroke();
        ctx.setLineDash([]);
        if (m.label) {
          const fontSz = Math.max(10, Math.min(24, Math.min(w, h) * 0.22));
          ctx.font = `700 ${fontSz.toFixed(1)}px system-ui, -apple-system, sans-serif`;
          ctx.fillStyle = st.css;
          ctx.fillText(`${st.icon} ${m.label}`, x + 6, y + fontSz + 4);
        }
        ctx.restore();
      }
    }

    // Coleta observações manuais dos itens visíveis para numerar selos na planta e listar no rodapé
    const obsMap = new Map(); // tag -> { num, tag, text }
    const obsEntries = [];
    if (pranchaShowHotspots && pranchaTags.length) {
      const seenObsTags = new Set();
      const sortedTagsForObs = [...pranchaTags].sort((a, b) => a.tag.localeCompare(b.tag, 'pt-BR', { numeric: true }));
      for (const t of sortedTagsForObs) {
        if (seenObsTags.has(t.tag)) continue;
        const sp = findSpoolByTag(t.tag);
        const stKey = getVisualStatusKey(sp);
        const visible = !hasFilter || (matchesStatusFilter(stKey) && tagMatchesKindFilter(t.tag));
        if (!visible) continue;
        if (isManualTagObservation(t.tag, sp)) {
          const txt = getTagObservationText(t.tag, sp);
          if (txt) {
            seenObsTags.add(t.tag);
            const entry = { num: obsEntries.length + 1, tag: t.tag, text: txt };
            obsMap.set(t.tag, entry);
            obsEntries.push(entry);
          }
        }
      }
    }
    // Inclui observações manuais de marcações de tubo/cavalete visíveis
    for (const m of markups) {
      if ((m.kind === 'pipe' || m.kind === 'region') && String(m.notes || '').trim()) {
        const stKey = getMarkupVisualStatusKey(m);
        if (!matchesStatusFilter(stKey) || !matchesKindFilter(m)) continue;
        obsEntries.push({
          num: obsEntries.length + 1,
          tag: m.label || (m.kind === 'region' ? 'Cavalete' : 'Tubo'),
          text: String(m.notes).trim()
        });
      }
    }

    // 2) Desenha TAGs (ou máscara branca nos itens filtrados fora)
    if (pranchaShowHotspots && pranchaTags.length) {
      for (const t of pranchaTags) {
        const sp = findSpoolByTag(t.tag);
        const stKey = getVisualStatusKey(sp);
        const visible = !hasFilter || (matchesStatusFilter(stKey) && tagMatchesKindFilter(t.tag));
        const cx = t.xPct * sheetW;
        const cy = t.yPct * sheetH;
        const bw = (t.wPct || 0.012) * sheetW;
        const bh = (t.hPct || 0.009) * sheetH;

        if (!visible) {
          const mw = Math.min(0.11, (t.wPct || 0.012) * 1.45) * sheetW;
          const mh = Math.min(0.11, (t.hPct || 0.009) * 1.80) * sheetH;
          ctx.save();
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(cx - mw / 2, cy - mh / 2, mw, mh);
          ctx.restore();
          continue;
        }

        const st = STATUS_META[stKey] || STATUS_META['not-started'];
        let tagBoxRight = cx + bw / 2;
        let tagBoxTop = cy - bh / 2;
        ctx.save();
        if (pranchaTagStyle === 'clean') {
          const padX = Math.max(2, bw * 0.14);
          const padY = Math.max(1.5, bh * 0.18);
          const rx = cx - bw / 2 - padX;
          const ry = cy - bh / 2 - padY;
          const rw = bw + padX * 2;
          const rh = bh + padY * 2;
          tagBoxRight = rx + rw;
          tagBoxTop = ry;
          ctx.globalAlpha = 0.52;
          ctx.fillStyle = st.bg;
          drawRoundedRect(ctx, rx, ry, rw, rh, Math.max(2, rh * 0.25));
          ctx.fill();
          ctx.globalAlpha = 0.92;
          ctx.strokeStyle = st.border;
          ctx.lineWidth = Math.max(1.2, 1.4 * scaleFactor);
          ctx.stroke();
        } else {
          const fontSz = Math.max(10, Math.min(22, bh * 1.05));
          ctx.font = `800 ${fontSz.toFixed(1)}px ui-monospace, Consolas, monospace`;
          const txtW = ctx.measureText(t.tag).width;
          const rw = Math.max(bw, txtW + fontSz * 0.85);
          const rh = Math.max(bh, fontSz * 1.45);
          const rx = cx - rw / 2;
          const ry = cy - rh / 2;
          tagBoxRight = rx + rw;
          tagBoxTop = ry;
          ctx.fillStyle = st.bg;
          ctx.strokeStyle = st.border;
          ctx.lineWidth = Math.max(1.4, 1.5 * scaleFactor);
          drawRoundedRect(ctx, rx, ry, rw, rh, rh * 0.45);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = st.css;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(t.tag, cx, cy + 0.5);
        }

        // Selo numerado discreto no canto superior direito da TAG quando há observação
        const obsEntry = obsMap.get(t.tag);
        if (obsEntry) {
          const badgeR = Math.max(7.5, Math.min(14, Math.max(bh * 0.42, 7.5 * scaleFactor * 0.45)));
          const bx = tagBoxRight + badgeR * 0.25;
          const by = tagBoxTop - badgeR * 0.15;
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#d97706';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(1.5, badgeR * 0.22);
          ctx.beginPath();
          ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = `800 ${Math.round(badgeR * 1.18)}px system-ui, -apple-system, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(obsEntry.num), bx, by + 0.5);
        }
        ctx.restore();
      }
    }

    // 2.5) Desenha anotações de texto livre em alta resolução por cima da planta
    for (const m of textMarkupsToDraw) {
      const lines = String(m.text).split(/\r?\n/).filter((l, idx, arr) => l.length > 0 || (idx > 0 && idx < arr.length - 1));
      if (!lines.length) continue;
      const fontSz = Math.max(10, Math.min(72, (Number(m.fontSize) || 11) * scaleFactor));
      const lineH = fontSz * 1.28;
      const padX = fontSz * 0.48;
      const padY = fontSz * 0.34;
      const col = m.color || '#dc2626';
      ctx.save();
      ctx.font = `700 ${fontSz.toFixed(1)}px system-ui, -apple-system, Segoe UI, sans-serif`;
      const maxLineW = Math.max(...lines.map(l => ctx.measureText(l).width), fontSz * 1.5);
      const boxW = maxLineW + padX * 2;
      const boxH = lines.length * lineH + padY * 2;
      const x = (Number(m.xPct) || 0) * sheetW;
      const y = (Number(m.yPct) || 0) * sheetH;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.5, fontSz * 0.11);
      drawRoundedRect(ctx, x, y, boxW, boxH, Math.max(4, fontSz * 0.28));
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      lines.forEach((ln, idx) => {
        ctx.fillText(ln, x + padX, y + padY + idx * lineH);
      });
      ctx.restore();
    }

    if (!includeHeaderFooter) return sheetCanvas;

    // 3) Compõe moldura executiva com cabeçalho + legenda de cores + quadro de observações no rodapé
    const headH = Math.max(64, Math.round(sheetW * 0.032));
    const footH = Math.max(58, Math.round(sheetW * 0.028));
    const pad = Math.max(18, Math.round(sheetW * 0.012));

    // Pré-calcula layout do quadro de observações (se houver observações manuais)
    const obsFontSz = Math.max(13, Math.round(footH * 0.27));
    const obsLineH = Math.round(obsFontSz * 1.42);
    const obsCols = sheetW >= 2200 ? 3 : (sheetW >= 1300 ? 2 : 1);
    const obsColGap = Math.max(22, Math.round(sheetW * 0.014));
    const obsColW = (sheetW - pad * 2 - obsColGap * (obsCols - 1)) / obsCols;
    const obsWrappedItems = [];
    let obsPanelH = 0;

    if (obsEntries.length) {
      const mCanvas = document.createElement('canvas');
      const mctx = mCanvas.getContext('2d');
      mctx.font = `600 ${obsFontSz}px system-ui, -apple-system, sans-serif`;
      const badgeSpace = Math.round(obsFontSz * 2.1);
      const maxTxtW = Math.max(140, obsColW - badgeSpace);

      for (const item of obsEntries) {
        const fullText = `${item.tag}: ${item.text.replace(/\s*\r?\n\s*/g, ' · ')}`;
        const words = fullText.split(/\s+/);
        const wrapped = [];
        let cur = '';
        for (const w of words) {
          const test = cur ? `${cur} ${w}` : w;
          if (mctx.measureText(test).width > maxTxtW && cur) {
            wrapped.push(cur);
            cur = w;
          } else {
            cur = test;
          }
        }
        if (cur) wrapped.push(cur);
        obsWrappedItems.push({ num: item.num, tag: item.tag, lines: wrapped });
      }

      const perCol = Math.ceil(obsWrappedItems.length / obsCols);
      let maxColH = 0;
      for (let c = 0; c < obsCols; c++) {
        const slice = obsWrappedItems.slice(c * perCol, (c + 1) * perCol);
        const colH = slice.reduce((acc, it) => acc + it.lines.length * obsLineH + Math.round(obsFontSz * 0.45), 0);
        if (colH > maxColH) maxColH = colH;
      }
      const obsTitleH = Math.round(obsFontSz * 1.9);
      obsPanelH = obsTitleH + maxColH + Math.round(obsFontSz * 1.1);
    }

    const out = document.createElement('canvas');
    out.width = sheetW;
    out.height = sheetH + headH + footH + obsPanelH;
    const octx = out.getContext('2d', { alpha: false });
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, out.width, out.height);

    // Cabeçalho escuro
    octx.fillStyle = '#0f172a';
    octx.fillRect(0, 0, out.width, headH);
    const titleSz = Math.max(18, Math.round(headH * 0.34));
    const subSz = Math.max(13, Math.round(headH * 0.23));
    octx.fillStyle = '#ffffff';
    octx.font = `800 ${titleSz}px system-ui, -apple-system, sans-serif`;
    const prTitle = copy
      ? `CÓPIA: ${copy.name} · ${dhCode} · ${curPrancha?.code || 'Prancha 2D'}`
      : `${dhCode} · ${curPrancha?.code || 'Prancha 2D'}${(!curPrancha?.customRenamed && curPrancha?.area) ? ` — ${curPrancha.area}` : ''}`;
    octx.fillText(prTitle, pad, Math.round(headH * 0.46));

    octx.fillStyle = '#cbd5e1';
    octx.font = `600 ${subSz}px system-ui, -apple-system, sans-serif`;
    const nowStr = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    const filterLbl = getActivePranchaFilterSummary();
    octx.fillText(`Filtro: ${filterLbl} · Gerado em ${nowStr}`, pad, Math.round(headH * 0.80));

    // KPI rápido à direita do cabeçalho
    const { kpis, totalInstalled, pctInstalled } = collectPranchaReportRows();
    const kpiTxt = `Total: ${kpis.total}  |  Instalados: ${totalInstalled} (${pctInstalled}%)  |  Hoje: ${kpis['installed-today']}  |  Recebidos: ${kpis.received}  |  Pendentes: ${kpis['not-started']}`;
    octx.textAlign = 'right';
    octx.fillStyle = '#34d399';
    octx.font = `800 ${subSz}px system-ui, -apple-system, sans-serif`;
    octx.fillText(kpiTxt, out.width - pad, Math.round(headH * 0.62));
    octx.textAlign = 'left';

    // Planta pintada no meio
    octx.drawImage(sheetCanvas, 0, headH);

    // Rodapé com legenda de cores
    const fy = headH + sheetH;
    octx.fillStyle = '#f8fafc';
    octx.fillRect(0, fy, out.width, footH);
    octx.strokeStyle = '#cbd5e1';
    octx.lineWidth = 2;
    octx.beginPath();
    octx.moveTo(0, fy);
    octx.lineTo(out.width, fy);
    octx.stroke();

    const legendItems = [
      { key: 'installed-today', label: `Instalado Hoje (${kpis['installed-today']})` },
      { key: 'installed', label: `Instalado Anterior (${kpis.installed})` },
      { key: 'received', label: `Recebido (${kpis.received})` },
      { key: 'not-started', label: `Pendente (${kpis['not-started']})` },
      { key: 'rejected', label: `Reprovado (${kpis.rejected})` },
      { key: 'returned', label: `Devolvido (${kpis.returned})` }
    ];
    const legSz = Math.max(13, Math.round(footH * 0.28));
    octx.font = `700 ${legSz}px system-ui, -apple-system, sans-serif`;
    let lx = pad;
    const ly = fy + Math.round(footH * 0.54);
    const dotR = Math.max(6, Math.round(legSz * 0.42));
    for (const item of legendItems) {
      const meta = STATUS_META[item.key];
      octx.fillStyle = meta.stroke;
      octx.beginPath();
      octx.arc(lx + dotR, ly - Math.round(legSz * 0.1), dotR, 0, Math.PI * 2);
      octx.fill();
      octx.fillStyle = '#0f172a';
      octx.fillText(item.label, lx + dotR * 2 + 8, ly + Math.round(legSz * 0.22));
      lx += dotR * 2 + 8 + octx.measureText(item.label).width + Math.max(20, Math.round(sheetW * 0.015));
    }

    // Quadro de Observações da Prancha (logo abaixo da legenda, quando houver)
    if (obsPanelH > 0 && obsWrappedItems.length) {
      const oy = fy + footH;
      octx.fillStyle = '#fffbeb';
      octx.fillRect(0, oy, out.width, obsPanelH);
      octx.strokeStyle = '#fcd34d';
      octx.lineWidth = 2;
      octx.beginPath();
      octx.moveTo(0, oy);
      octx.lineTo(out.width, oy);
      octx.stroke();

      const obsTitleSz = Math.round(obsFontSz * 1.05);
      octx.fillStyle = '#92400e';
      octx.font = `800 ${obsTitleSz}px system-ui, -apple-system, sans-serif`;
      octx.textAlign = 'left';
      octx.textBaseline = 'top';
      octx.fillText(`💬 OBSERVAÇÕES DA PRANCHA (${obsWrappedItems.length})`, pad, oy + Math.round(obsFontSz * 0.55));

      const perCol = Math.ceil(obsWrappedItems.length / obsCols);
      const badgeR = Math.round(obsFontSz * 0.62);
      const badgeSpace = Math.round(obsFontSz * 2.1);
      const listStartY = oy + Math.round(obsFontSz * 2.05);

      for (let c = 0; c < obsCols; c++) {
        const slice = obsWrappedItems.slice(c * perCol, (c + 1) * perCol);
        const colX = pad + c * (obsColW + obsColGap);
        let curY = listStartY;
        for (const it of slice) {
          // Bolinha numerada combinando com o selo na planta
          octx.fillStyle = '#d97706';
          octx.beginPath();
          octx.arc(colX + badgeR, curY + Math.round(obsFontSz * 0.52), badgeR, 0, Math.PI * 2);
          octx.fill();
          octx.fillStyle = '#ffffff';
          octx.font = `800 ${Math.round(obsFontSz * 0.82)}px system-ui, -apple-system, sans-serif`;
          octx.textAlign = 'center';
          octx.textBaseline = 'middle';
          octx.fillText(String(it.num), colX + badgeR, curY + Math.round(obsFontSz * 0.54));

          octx.textAlign = 'left';
          octx.textBaseline = 'top';
          octx.fillStyle = '#0f172a';
          octx.font = `600 ${obsFontSz}px system-ui, -apple-system, sans-serif`;
          it.lines.forEach((ln, idx) => {
            octx.fillText(ln, colX + badgeSpace, curY + idx * obsLineH);
          });
          curY += it.lines.length * obsLineH + Math.round(obsFontSz * 0.45);
        }
      }
    }

    return out;
  }

  async function downloadPaintedPranchaPng() {
    const curPrancha = getCurrentPranchaObj();
    const copy = getActiveCopy();
    const dhCode = (copy?.sourceType === 'upload' ? 'PDF_Avulso' : getActiveDhCode()).replace(/\s+/g, '_');
    const chUnit = getActiveChillerUnit();
    const chSlug = chUnit ? `_${chUnit.id}` : '';
    const codeSlug = String(curPrancha?.code || 'Prancha_2D').replace(/[^A-Za-z0-9._-]+/g, '_') + chSlug;
    setBusy('Gerando imagem da planta pintada em alta resolução…');
    try {
      const targetW = isTouchOrTabletDevice() ? 4200 : 5400;
      const canvas = await renderPaintedPranchaCanvas({ maxWidth: targetW, includeHeaderFooter: true });
      if (!canvas) {
        if (typeof toast === 'function') toast('Nenhuma prancha carregada para baixar.', true);
        return;
      }
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `Planta_Pintada_${dhCode}_${codeSlug}_${todayLocalStr()}.png`;
      a.click();
      setStatusMsg(`🖼️ Planta pintada baixada (${canvas.width}×${canvas.height}px)!`);
      if (typeof toast === 'function') toast('🖼️ Planta pintada baixada em alta resolução (PNG)!');
    } catch (err) {
      console.error('Erro ao baixar planta pintada:', err);
      if (typeof toast === 'function') toast('Não foi possível gerar a imagem da planta.', true);
    } finally {
      setBusy('');
    }
  }

  async function canvasToJpegBytes(canvas, quality = 0.92) {
    const blob = await new Promise(resolve => {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(b => resolve(b), 'image/jpeg', quality);
      } else {
        resolve(null);
      }
    });
    if (blob) {
      return new Uint8Array(await blob.arrayBuffer());
    }
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',')[1] || '';
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function buildSingleImagePdfBlob(jpegBytes, imgW, imgH) {
    // Define página proporcional à imagem com lado maior em tamanho A3 (420mm = 1190.55pt)
    const maxDimPt = 1190.55;
    let pageW;
    let pageH;
    if (imgW >= imgH) {
      pageW = maxDimPt;
      pageH = Number((maxDimPt * (imgH / imgW)).toFixed(2));
    } else {
      pageH = maxDimPt;
      pageW = Number((maxDimPt * (imgW / imgH)).toFixed(2));
    }

    const enc = new TextEncoder();
    const parts = [];
    let offset = 0;
    const pushStr = (s) => {
      const b = enc.encode(s);
      parts.push(b);
      offset += b.length;
    };
    const pushBytes = (b) => {
      parts.push(b);
      offset += b.length;
    };

    // Cabeçalho PDF 1.4 + marcador binário
    pushStr('%PDF-1.4\n');
    pushBytes(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));

    const offsets = [0]; // objeto 0 (livre)

    // 1: Catalog
    offsets.push(offset);
    pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    // 2: Pages
    offsets.push(offset);
    pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

    // 3: Page
    offsets.push(offset);
    pushStr(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
      `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
    );

    // 4: Image XObject (JPEG embutido via DCTDecode)
    offsets.push(offset);
    pushStr(
      `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
    );
    pushBytes(jpegBytes);
    pushStr('\nendstream\nendobj\n');

    // 5: Page Content Stream
    const contentStream = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
    const contentBytes = enc.encode(contentStream);
    offsets.push(offset);
    pushStr(`5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushStr('endstream\nendobj\n');

    // Tabela xref
    const xrefOffset = offset;
    pushStr(`xref\n0 ${offsets.length}\n`);
    pushStr('0000000000 65535 f \n');
    for (let i = 1; i < offsets.length; i++) {
      pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    }
    pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

    return new Blob(parts, { type: 'application/pdf' });
  }

  async function downloadPaintedPranchaPdf() {
    const curPrancha = getCurrentPranchaObj();
    const copy = getActiveCopy();
    const dhCode = (copy?.sourceType === 'upload' ? 'PDF_Avulso' : getActiveDhCode()).replace(/\s+/g, '_');
    const chUnit = getActiveChillerUnit();
    const chSlug = chUnit ? `_${chUnit.id}` : '';
    const codeSlug = String(curPrancha?.code || 'Prancha_2D').replace(/[^A-Za-z0-9._-]+/g, '_') + chSlug;
    setBusy('Gerando PDF da planta pintada em alta resolução…');
    try {
      const targetW = isTouchOrTabletDevice() ? 4200 : 5400;
      const canvas = await renderPaintedPranchaCanvas({ maxWidth: targetW, includeHeaderFooter: true });
      if (!canvas) {
        if (typeof toast === 'function') toast('Nenhuma prancha carregada para baixar.', true);
        return;
      }
      const jpegBytes = await canvasToJpegBytes(canvas, 0.95);
      const pdfBlob = buildSingleImagePdfBlob(jpegBytes, canvas.width, canvas.height);
      const url = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Planta_Pintada_${dhCode}_${codeSlug}_${todayLocalStr()}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setStatusMsg(`📕 Planta pintada baixada em PDF (${canvas.width}×${canvas.height}px)!`);
      if (typeof toast === 'function') toast('📕 Planta pintada baixada em alta resolução (PDF)!');
    } catch (err) {
      console.error('Erro ao baixar planta pintada em PDF:', err);
      if (typeof toast === 'function') toast('Não foi possível gerar o PDF da planta.', true);
    } finally {
      setBusy('');
    }
  }

  function exportPranchaTableExcel() {
    const curPrancha = getCurrentPranchaObj();
    const copy = getActiveCopy();
    const dhCode = copy?.sourceType === 'upload' ? 'PDF Avulso' : getActiveDhCode();
    const codeSlug = String(curPrancha?.code || 'Prancha').replace(/[^A-Za-z0-9._-]+/g, '_');
    const { visibleRows } = collectPranchaReportRows();
    const isSup = isSupportMode();
    const header = ['TAG', isSup ? 'Classificação' : 'Tipo', 'Diâmetro', 'Setor', 'Status', 'Data', 'Responsável', 'Observação'];
    const rows = [header, ...visibleRows.map(r => [r.tag, r.typeLabel, r.diameter, r.sector, r.stMeta.label, r.date, r.by, r.notes])];

    if (typeof XLSX !== 'undefined') {
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, isSup ? 'Suportes_Prancha' : 'Spools_Prancha');
      XLSX.writeFile(wb, `Relatorio_${dhCode.replace(/\s+/g, '_')}_${codeSlug}_${todayLocalStr()}.xlsx`);
      if (typeof toast === 'function') toast(`📥 Planilha exportada com ${visibleRows.length} itens da prancha!`);
    } else {
      const csv = rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Relatorio_${dhCode.replace(/\s+/g, '_')}_${codeSlug}_${todayLocalStr()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      if (typeof toast === 'function') toast(`📥 CSV exportado com ${visibleRows.length} itens da prancha!`);
    }
  }

  async function openPaintedPranchaReport() {
    const curPrancha = getCurrentPranchaObj();
    const copy = getActiveCopy();
    const dhCode = copy?.sourceType === 'upload' ? 'PDF Avulso' : getActiveDhCode();
    const isSup = isSupportMode();
    const filterLbl = getActivePranchaFilterSummary();
    const { visibleRows, kpis, totalInstalled, pctInstalled } = collectPranchaReportRows();
    setBusy('Montando relatório com planta pintada em ultra resolução…');
    try {
      const targetW = isTouchOrTabletDevice() ? 4200 : 6000;
      const canvas = await renderPaintedPranchaCanvas({ maxWidth: targetW, includeHeaderFooter: false });
      if (!canvas) {
        if (typeof toast === 'function') toast('Nenhuma prancha carregada para gerar relatório.', true);
        return;
      }
      const imgData = canvas.toDataURL('image/png');
      const imgW = canvas.width;
      const imgH = canvas.height;
      const nowStr = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
      const userName = window.currentUser?.name || 'Operador';
      const baseOrigin = window.location.origin + window.location.pathname.replace(/[^/]*$/, '');
      const win = window.open('', '_blank', 'width=1280,height=900');
      if (!win) {
        if (typeof toast === 'function') toast('Permita pop-ups no navegador para abrir o relatório PDF.', true);
        return;
      }
      const titlePrefix = copy ? `CÓPIA (${copy.name}) — ` : '';
      const rowsHtml = visibleRows.length ? visibleRows.map(r => `
        <tr>
          <td><strong>${escHtml(r.tag)}</strong></td>
          <td>${escHtml(r.typeLabel)}</td>
          <td>${escHtml(r.diameter)}</td>
          <td>${escHtml(r.sector)}</td>
          <td><span class="st-pill" style="color:${r.stMeta.css};background:${r.stMeta.bg};border-color:${r.stMeta.border};">${r.stMeta.icon} ${escHtml(r.stMeta.label)}</span></td>
          <td>${escHtml(r.date)}</td>
          <td>${escHtml(r.by)}</td>
          <td>${escHtml(r.notes)}</td>
        </tr>
      `).join('') : `<tr><td colspan="8" style="text-align:center;color:#64748b;padding:18px;">Nenhum item visível com o filtro atual.</td></tr>`;

      win.document.write(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Relatório Planta Pintada — ${escHtml(titlePrefix)}${escHtml(dhCode)} · ${escHtml(curPrancha?.code || 'Prancha 2D')}</title>
  <style>
    @page { size: A4 landscape; margin: 8mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; background: #f1f5f9; }
    .no-print { position: sticky; top: 0; z-index: 10; display: flex; gap: 8px; align-items: center; justify-content: space-between; padding: 10px 18px; background: #0f172a; color: #fff; flex-wrap: wrap; }
    .no-print .btns { display: flex; gap: 8px; flex-wrap: wrap; }
    .no-print button { border: 0; border-radius: 7px; padding: 8px 14px; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
    .btn-pdf { background: #10b981; color: #064e3b; }
    .btn-png { background: #38bdf8; color: #0c4a6e; }
    .btn-xls { background: #f8fafc; color: #0f172a; }
    .sheet { max-width: 1240px; margin: 16px auto; background: #fff; border-radius: 10px; padding: 18px 22px; box-shadow: 0 2px 12px rgba(15,23,42,.08); }
    .hdr { display: flex; align-items: center; justify-content: space-between; gap: 16px; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; }
    .hdr img { height: 34px; object-fit: contain; }
    .hdr-mid { flex: 1; }
    .hdr-mid h1 { margin: 0; font-size: 16px; color: #0f172a; }
    .hdr-mid p { margin: 2px 0 0; font-size: 11.5px; color: #475569; }
    .kpis { display: grid; grid-template-columns: repeat(6, 1fr); gap: 7px; margin-bottom: 10px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 7px; padding: 6px 9px; background: #f8fafc; }
    .kpi span { display: block; font-size: 10.5px; font-weight: 700; color: #475569; }
    .kpi strong { font-size: 16px; color: #0f172a; }
    .plant-box { border: 1.5px solid #cbd5e1; border-radius: 8px; overflow: hidden; background: #fff; margin-bottom: 8px; break-inside: avoid; page-break-inside: avoid; }
    .plant-zoom-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 12px; background: #f1f5f9; border-bottom: 1px solid #e2e8f0; font-size: 11.5px; color: #334155; }
    .plant-zoom-bar .z-btns { display: flex; align-items: center; gap: 5px; }
    .plant-zoom-bar button { border: 1px solid #cbd5e1; background: #fff; color: #0f172a; border-radius: 5px; padding: 3px 9px; font-size: 12px; font-weight: 700; cursor: pointer; }
    .plant-zoom-bar button:hover { background: #e2e8f0; }
    .plant-stage-wrap { overflow: auto; max-height: 76vh; background: #e2e8f0; text-align: center; cursor: zoom-in; }
    .plant-stage-wrap.is-zoomed { cursor: grab; text-align: left; }
    .plant-stage-wrap.is-grabbing { cursor: grabbing; }
    .plant-stage-wrap img { display: block; width: 100%; max-width: 100%; height: auto; margin: 0 auto; background: #fff; image-rendering: auto; }
    .plant-stage-wrap.is-zoomed img { max-width: none; margin: 0; }
    .legend { display: flex; flex-wrap: wrap; gap: 8px 16px; padding: 6px 12px; background: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 11.5px; font-weight: 700; }
    .legend span { display: inline-flex; align-items: center; gap: 5px; }
    .dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
    .tbl-title { margin: 14px 0 8px; font-size: 14px; font-weight: 800; page-break-before: always; break-before: page; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th, td { border: 1px solid #e2e8f0; padding: 5px 7px; text-align: left; }
    th { background: #0f172a; color: #fff; font-size: 10.5px; }
    tr:nth-child(even) td { background: #f8fafc; }
    .st-pill { display: inline-block; padding: 2px 7px; border-radius: 999px; border: 1px solid; font-weight: 700; font-size: 10.5px; white-space: nowrap; }
    @media print {
      body { background: #fff; }
      .no-print, .plant-zoom-bar { display: none !important; }
      .sheet { max-width: none; margin: 0; padding: 0; box-shadow: none; border-radius: 0; }
      .hdr { padding-bottom: 6px; margin-bottom: 7px; }
      .kpis { margin-bottom: 7px; }
      .plant-box { margin-bottom: 0; }
      .plant-stage-wrap { overflow: visible !important; max-height: none !important; background: #fff !important; }
      .plant-stage-wrap img { width: auto !important; max-height: 142mm !important; max-width: 100% !important; height: auto !important; margin: 0 auto !important; object-fit: contain; }
      .tbl-title { margin-top: 0; }
    }
  </style>
</head>
<body>
  <div class="no-print">
    <strong>📄 Relatório da Planta Pintada — ${escHtml(titlePrefix)}${escHtml(dhCode)} · ${escHtml(curPrancha?.code || 'Prancha 2D')} (${imgW}×${imgH}px)</strong>
    <div class="btns">
      <button type="button" class="btn-pdf" onclick="window.print()">🖨️ Salvar em PDF / Imprimir</button>
      <button type="button" class="btn-png" onclick="window.opener?.ProjetosVistas?.downloadPaintedPranchaPdf?.()">📕 Baixar Planta (PDF)</button>
      <button type="button" class="btn-png" onclick="window.opener?.ProjetosVistas?.downloadPaintedPranchaPng?.()">🖼️ Baixar Planta (PNG)</button>
      <button type="button" class="btn-xls" onclick="window.opener?.ProjetosVistas?.exportPranchaTableExcel?.()">📥 Baixar Excel (.xlsx)</button>
    </div>
  </div>
  <div class="sheet">
    <div class="hdr">
      <img src="${baseOrigin}assets/heating-cooling-logo.png" alt="Heating Cooling" onerror="this.style.display='none'" />
      <div class="hdr-mid">
        <h1>Relatório de Avanço em Planta — ${escHtml(titlePrefix)}${escHtml(dhCode)} · ${escHtml(curPrancha?.code || 'Prancha 2D')}</h1>
        <p>${escHtml((!curPrancha?.customRenamed && curPrancha?.area) ? curPrancha.area : (curPrancha?.pavimento || ''))} · Filtro: <strong>${escHtml(filterLbl)}</strong> · Emitido em ${escHtml(nowStr)} por ${escHtml(userName)}</p>
      </div>
      <img src="${baseOrigin}assets/afonso-franca-logo.png" alt="Afonso França" onerror="this.style.display='none'" />
    </div>

    <div class="kpis">
      <div class="kpi"><span>Total Visível</span><strong>${kpis.total}</strong></div>
      <div class="kpi" style="border-color:#93c5fd;background:#eff6ff;"><span>🔵 Instalado Hoje</span><strong style="color:#1d4ed8;">${kpis['installed-today']}</strong></div>
      <div class="kpi" style="border-color:#86efac;background:#f0fdf4;"><span>🟢 Total Instalado</span><strong style="color:#15803d;">${totalInstalled} (${pctInstalled}%)</strong></div>
      <div class="kpi" style="border-color:#fde68a;background:#fffbeb;"><span>🟡 Recebido</span><strong style="color:#b45309;">${kpis.received}</strong></div>
      <div class="kpi"><span>⚪ Pendente</span><strong>${kpis['not-started']}</strong></div>
      <div class="kpi" style="border-color:#fca5a5;background:#fef2f2;"><span>🔴 Reprov. / ↩️ Devolv.</span><strong style="color:#b91c1c;">${kpis.rejected} / ${kpis.returned}</strong></div>
    </div>

    <div class="plant-box">
      <div class="plant-zoom-bar">
        <span>🔍 Planta em Ultra Resolução (${imgW}×${imgH}px) — clique na planta ou use os botões para dar zoom nos spools</span>
        <div class="z-btns">
          <button type="button" id="rpZoomOut" title="Diminuir zoom">−</button>
          <span id="rpZoomLbl" style="min-width:52px;text-align:center;font-weight:800;">Ajustar</span>
          <button type="button" id="rpZoomIn" title="Aumentar zoom">+</button>
          <button type="button" id="rpZoomFit" title="Ajustar à largura">⊞ Ajustar</button>
        </div>
      </div>
      <div class="plant-stage-wrap" id="rpPlantWrap">
        <img id="rpPlantImg" src="${imgData}" alt="Planta Pintada" draggable="false" />
      </div>
      <div class="legend">
        <span><i class="dot" style="background:#2563eb;"></i> Instalado Hoje (${kpis['installed-today']})</span>
        <span><i class="dot" style="background:#22c55e;"></i> Instalado Anterior (${kpis.installed})</span>
        <span><i class="dot" style="background:#f59e0b;"></i> Recebido (${kpis.received})</span>
        <span><i class="dot" style="background:#94a3b8;"></i> Pendente (${kpis['not-started']})</span>
        <span><i class="dot" style="background:#ef4444;"></i> Reprovado (${kpis.rejected})</span>
        <span><i class="dot" style="background:#f97316;"></i> Devolvido (${kpis.returned})</span>
      </div>
    </div>

    <div class="tbl-title">${isSup ? '🔩 Detalhamento de Suportes da Prancha' : '🏷️ Detalhamento de Spools / TAGs da Prancha'} (${visibleRows.length} itens)</div>
    <table>
      <thead>
        <tr>
          <th>TAG</th>
          <th>${isSup ? 'CLASSIFICAÇÃO' : 'TIPO'}</th>
          <th>DIÂMETRO</th>
          <th>SETOR</th>
          <th>STATUS</th>
          <th>DATA</th>
          <th>RESPONSÁVEL</th>
          <th>OBSERVAÇÃO</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </div>
  <script>
    (function () {
      const wrap = document.getElementById('rpPlantWrap');
      const img = document.getElementById('rpPlantImg');
      const lbl = document.getElementById('rpZoomLbl');
      const btnIn = document.getElementById('rpZoomIn');
      const btnOut = document.getElementById('rpZoomOut');
      const btnFit = document.getElementById('rpZoomFit');
      const natW = ${imgW};
      let zoomPct = 0; // 0 = ajustar à largura
      function applyZoom(nextPct, clientX, clientY) {
        const prevW = img.getBoundingClientRect().width || wrap.clientWidth;
        const prevH = img.getBoundingClientRect().height || wrap.clientHeight;
        const rect = wrap.getBoundingClientRect();
        const relX = clientX != null ? (wrap.scrollLeft + clientX - rect.left) / Math.max(1, prevW) : 0.5;
        const relY = clientY != null ? (wrap.scrollTop + clientY - rect.top) / Math.max(1, prevH) : 0.5;
        zoomPct = nextPct <= 0 ? 0 : Math.max(25, Math.min(250, Math.round(nextPct)));
        if (zoomPct === 0) {
          wrap.classList.remove('is-zoomed');
          img.style.width = '';
          lbl.textContent = 'Ajustar';
          wrap.scrollLeft = 0;
          wrap.scrollTop = 0;
        } else {
          wrap.classList.add('is-zoomed');
          const targetW = Math.max(wrap.clientWidth, Math.round(natW * (zoomPct / 100)));
          img.style.width = targetW + 'px';
          lbl.textContent = zoomPct + '%';
          requestAnimationFrame(() => {
            const newW = img.getBoundingClientRect().width;
            const newH = img.getBoundingClientRect().height;
            const anchorX = clientX != null ? (clientX - rect.left) : (wrap.clientWidth / 2);
            const anchorY = clientY != null ? (clientY - rect.top) : (wrap.clientHeight / 2);
            wrap.scrollLeft = Math.max(0, relX * newW - anchorX);
            wrap.scrollTop = Math.max(0, relY * newH - anchorY);
          });
        }
      }
      const getCurrentBasePct = () => Math.max(25, Math.round(((img.getBoundingClientRect().width || wrap.clientWidth) / Math.max(1, natW)) * 100));
      btnIn.onclick = () => applyZoom((zoomPct === 0 ? getCurrentBasePct() : zoomPct) * 1.35);
      btnOut.onclick = () => {
        const cur = zoomPct === 0 ? getCurrentBasePct() : zoomPct;
        const next = cur / 1.35;
        applyZoom(next <= getCurrentBasePct() * 1.05 && zoomPct !== 0 ? 0 : next);
      };
      btnFit.onclick = () => applyZoom(0);
      wrap.addEventListener('wheel', e => {
        if (!e.ctrlKey && zoomPct === 0) return;
        e.preventDefault();
        const cur = zoomPct === 0 ? getCurrentBasePct() : zoomPct;
        const factor = e.deltaY < 0 ? 1.25 : 1 / 1.25;
        const next = cur * factor;
        applyZoom(next < 26 ? 0 : next, e.clientX, e.clientY);
      }, { passive: false });
      let drag = null;
      wrap.addEventListener('mousedown', e => {
        if (e.button !== 0) return;
        if (zoomPct === 0) {
          applyZoom(Math.max(70, getCurrentBasePct() * 2.2), e.clientX, e.clientY);
          return;
        }
        drag = { x: e.clientX, y: e.clientY, sl: wrap.scrollLeft, st: wrap.scrollTop };
        wrap.classList.add('is-grabbing');
      });
      window.addEventListener('mousemove', e => {
        if (!drag) return;
        wrap.scrollLeft = drag.sl - (e.clientX - drag.x);
        wrap.scrollTop = drag.st - (e.clientY - drag.y);
      });
      window.addEventListener('mouseup', () => {
        if (!drag) return;
        drag = null;
        wrap.classList.remove('is-grabbing');
      });
    })();
  <\/script>
</body>
</html>`);
      win.document.close();
      setStatusMsg(`📄 Relatório da planta pintada aberto em alta resolução (${imgW}×${imgH}px)! Use "Salvar em PDF / Imprimir" ou baixe em PNG/Excel.`);
    } catch (err) {
      console.error('Erro ao gerar relatório da planta:', err);
      if (typeof toast === 'function') toast('Não foi possível gerar o relatório da planta.', true);
    } finally {
      setBusy('');
    }
  }

  /* ================= Renderização da Interface ================= */
  function renderEmptyPranchaState() {
    const vp = $('pvViewport');
    if (!vp) return;
    if (isSupportMode()) {
      const supCadCount = getAllManifestDocs(activeDhId).filter(d => d.kind === 'caderno-suporte').length
        + customDocs.filter(d => d.kind === 'caderno-suporte' && d.dhId === activeDhId).length;
      vp.innerHTML = `
        <div class="pv-empty-stage">
          <h3>🔩 Nenhuma Prancha de Suportes cadastrada para ${escHtml(getActiveDhCode())}</h3>
          <p>Clique em <b>📤 Subir Projeto de Suporte</b> para carregar a prancha de suportes (<code>DE-SUP-...</code>) deste DH — ela será salva na nuvem e sincronizada automaticamente com o tablet e outros aparelhos.</p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:12px;">
            <button type="button" class="pv-btn primary" id="pvUploadSupBtn">📤 Subir Projeto de Suporte</button>
            ${supCadCount ? `<button type="button" class="pv-btn" id="pvGoCadSupBtn">📋 Abrir Cadernos Suportes (${supCadCount})</button>` : ''}
            <button type="button" class="pv-btn" id="pvSyncCloudSupBtn">🔄 Sincronizar da Nuvem</button>
            <button type="button" class="pv-btn" id="pvOpenMyPdfsFromSup">📂 Meus PDFs (${getAllManagedDocs().length})</button>
          </div>
        </div>
      `;
      const upBtn = $('pvUploadSupBtn');
      if (upBtn) upBtn.onclick = () => $('pvPdfInput')?.click();
      const cadBtn = $('pvGoCadSupBtn');
      if (cadBtn) cadBtn.onclick = () => switchMode('cadernos-suporte');
      const syncBtn = $('pvSyncCloudSupBtn');
      if (syncBtn) syncBtn.onclick = async () => {
        syncBtn.disabled = true;
        syncBtn.textContent = '⏳ Sincronizando…';
        try {
          const res = await syncCustomDocsWithCloud({ silent: false });
          const list = getSuportesList();
          if (list.length) {
            renderShellBody();
            await loadPrancha(list[0].id);
          } else if (typeof toast === 'function') {
            toast(res?.added ? 'Sincronizado!' : 'Nenhuma prancha de suportes encontrada na nuvem para este DH.', true);
          }
        } finally {
          if ($('pvSyncCloudSupBtn')) {
            $('pvSyncCloudSupBtn').disabled = false;
            $('pvSyncCloudSupBtn').textContent = '🔄 Sincronizar da Nuvem';
          }
        }
      };
      const myBtn = $('pvOpenMyPdfsFromSup');
      if (myBtn) myBtn.onclick = openManagePdfsModal;
      return;
    }
    vp.innerHTML = `
      <div class="pv-empty-stage">
        <h3>📐 Nenhuma prancha cadastrada para ${escHtml(getActiveDhCode())}</h3>
        <p>Clique em <b>📤 Subir PDF</b> para carregar uma prancha deste DH com detecção automática de TAGs, ou abra <b>📂 Meus PDFs</b> para gerenciar os arquivos já enviados.</p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:12px;">
          <button type="button" class="pv-btn primary" id="pvUploadPranchaBtn">📤 Subir PDF</button>
          <button type="button" class="pv-btn" id="pvOpenCopyFromEmpty">📋 Marcar PDF em Cópia</button>
          <button type="button" class="pv-btn" id="pvOpenMyPdfsFromPrancha">📂 Meus PDFs (${customDocs.length})</button>
        </div>
      </div>
    `;
    const upPrBtn = $('pvUploadPranchaBtn');
    if (upPrBtn) upPrBtn.onclick = () => $('pvPdfInput')?.click();
    const cpPrBtn = $('pvOpenCopyFromEmpty');
    if (cpPrBtn) cpPrBtn.onclick = openCopyModeModal;
    const myPrBtn = $('pvOpenMyPdfsFromPrancha');
    if (myPrBtn) myPrBtn.onclick = openManagePdfsModal;
    updateCopyBtnBadge();
  }

  function renderEmptyCadernoState() {
    const wrap = $('pvCadWrap');
    if (!wrap) return;
    if (isSupportCadernoMode()) {
      wrap.innerHTML = `
        <div class="pv-empty-stage">
          <h3>📋 Nenhum caderno de Suportes cadastrado para ${escHtml(getActiveDhCode())}</h3>
          <p>Clique em <b>📤 Subir Caderno de Suportes</b> para carregar o caderno de fabricação de suportes (<code>DF-SUP-...</code>) ou clique em <b>📂 Meus PDFs</b> para mover um arquivo já enviado.</p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:12px;">
            <button type="button" class="pv-btn primary" id="pvUploadCadSupBtn">📤 Subir Caderno de Suportes</button>
            <button type="button" class="pv-btn" id="pvOpenMyPdfsFromEmpty">📂 Meus PDFs (${customDocs.length})</button>
          </div>
        </div>
      `;
      const btn = $('pvUploadCadSupBtn');
      if (btn) btn.onclick = () => $('pvPdfInput')?.click();
      const myBtn = $('pvOpenMyPdfsFromEmpty');
      if (myBtn) myBtn.onclick = openManagePdfsModal;
      return;
    }
    wrap.innerHTML = `
      <div class="pv-empty-stage">
        <h3>📑 Nenhum caderno de spools cadastrado para ${escHtml(getActiveDhCode())}</h3>
        <p>Clique em <b>📤 Subir PDF</b> para carregar um caderno de fabricação e buscar qualquer TAG por página.</p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:12px;">
          <button type="button" class="pv-btn primary" id="pvUploadCadBtn">📤 Subir PDF</button>
          <button type="button" class="pv-btn" id="pvOpenMyPdfsFromCad">📂 Meus PDFs (${customDocs.length})</button>
        </div>
      </div>
    `;
    const upCadBtn = $('pvUploadCadBtn');
    if (upCadBtn) upCadBtn.onclick = () => $('pvPdfInput')?.click();
    const myCadBtn = $('pvOpenMyPdfsFromCad');
    if (myCadBtn) myCadBtn.onclick = openManagePdfsModal;
  }

  function renderShellBody(skipInitialLoad = false) {
    const body = $('pvBody');
    if (!body) return;

    // Desmonta 3D se estivermos saindo do modo 3D
    if (activeMode !== '3d' && window.Planta3D && typeof window.Planta3D.unmount === 'function') {
      window.Planta3D.unmount();
    }

    document.querySelectorAll('[data-pv-mode]').forEach(b => {
      b.classList.toggle('active', b.dataset.pvMode === activeMode);
    });

    if (activeMode === '3d') {
      body.innerHTML = `<div id="pvPlanta3dHost" class="pv-3d-host"></div>`;
      if (window.Planta3D && typeof window.Planta3D.mount === 'function') {
        window.Planta3D.mount($('pvPlanta3dHost'));
      }
      return;
    }

    if (isCadernoMode()) {
      body.innerHTML = `
        <div class="pv-cad-shell">
          <div class="pv-cad-toolbar">
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <select id="pvCadSelect" class="pv-select" aria-label="Selecionar caderno"></select>
              <button type="button" class="pv-btn" id="pvBtnRenameCad" title="Editar nome deste projeto/caderno" hidden>✏️ Renomear</button>
              <button type="button" class="pv-btn" id="pvBtnPrintCadPage" title="Imprimir somente a página atual em alta resolução" hidden>🖨️ Imprimir Página</button>
              <button type="button" class="pv-btn" id="pvBtnPrintCadAll" title="Imprimir o arquivo PDF completo (todas as páginas)" hidden>🖨️ Imprimir Tudo</button>
              <button type="button" class="pv-btn" id="pvBtnDownloadCad" title="Baixar arquivo PDF deste caderno" hidden>⬇️ Baixar PDF</button>
              <button type="button" class="pv-btn" id="pvBtnAppendCad" title="Anexar páginas de outro PDF (ex.: ficha de suporte faltante) dentro deste mesmo caderno" hidden>➕ Anexar PDF</button>
              <input type="file" id="pvAppendCadInput" accept=".pdf" multiple hidden>
              <button type="button" class="pv-btn" id="pvBtnDelCad" title="Excluir este caderno enviado" style="color:#b91c1c;border-color:#fca5a5;" hidden>🗑️ Excluir PDF</button>
            </div>
            <div class="pv-cad-search">
              <input type="search" id="pvCadTagInput" placeholder="${isSupportCadernoMode() ? 'Ir para TAG de suporte (ex: ST-0012)...' : 'Ir para TAG (ex: 1205, 1602, 1828)...'}" />
              <button type="button" class="pv-btn primary" id="pvCadTagGo">🔎 Buscar TAG</button>
              ${isSupportCadernoMode()
          ? `<button type="button" class="pv-btn primary" id="pvCadImportSup" title="Ler todos os suportes e quantidades deste caderno e cadastrar na Lista de Suportes">📥 Cadastrar Suportes na Lista</button>`
          : `<button type="button" class="pv-btn primary" id="pvCadImportSpools" title="Ler todos os spools deste caderno e cadastrar na Lista de Spools (sem alterar status existentes)">📥 Cadastrar Spools na Lista</button>`}
            </div>
            <div class="pv-cad-nav">
              <button type="button" class="pv-btn" id="pvCadPrev">◀</button>
              <span id="pvCadPageLbl" class="pv-page-lbl">Página 1 / 1</span>
              <button type="button" class="pv-btn" id="pvCadNext">▶</button>
              <button type="button" class="pv-btn" id="pvCadZOut">−</button>
              <button type="button" class="pv-btn" id="pvCadZIn">+</button>
            </div>
          </div>
          <div id="pvCadWrap" class="pv-cad-canvas-wrap">
            <canvas id="pvCadCanvas"></canvas>
          </div>
        </div>
      `;
      bindCadernoEvents();
      const cads = getCadernosList();
      if (!skipInitialLoad) {
        if (cads.length) loadCaderno(cads.some(c => c.id === activeCadernoId) ? activeCadernoId : cads[0].id);
        else {
          renderCadernoSelector();
          renderEmptyCadernoState();
        }
      } else {
        renderCadernoSelector();
      }
      return;
    }

    // Modo padrão: Pranchas & Cortes Interativos
    body.innerHTML = `
      <div class="pv-prancha-layout ${sideCollapsed ? 'side-collapsed' : ''}" id="pvPranchaLayout">
        <div class="pv-prancha-main">
          <div class="pv-subbar">
            <div class="pv-doc-grp">
              <select id="pvPranchaSelect" class="pv-select" aria-label="Selecionar prancha"></select>
              <button type="button" class="pv-btn" id="pvBtnRenamePrancha" title="Editar nome deste projeto/prancha" style="flex-shrink:0;" hidden>✏️ Renomear</button>
              <button type="button" class="pv-btn" id="pvBtnPrintPrancha" title="Imprimir o arquivo PDF original desta prancha" style="flex-shrink:0;" hidden>🖨️ Imprimir PDF</button>
              <button type="button" class="pv-btn" id="pvBtnDownloadPrancha" title="Baixar o arquivo PDF original desta prancha" style="flex-shrink:0;" hidden>⬇️ Baixar PDF</button>
              <button type="button" class="pv-btn" id="pvBtnReplaceRev" title="Substituir o PDF desta prancha por uma revisão mais nova mantendo todas as marcações e status" style="flex-shrink:0;" hidden>🔄 Trocar Revisão</button>
              <input type="file" id="pvReplaceRevInput" accept=".pdf" hidden>
              <button type="button" class="pv-btn" id="pvBtnMoveCat" title="Mover este PDF entre Pranchas e Suportes" style="flex-shrink:0;" hidden>${isSupportMode() ? '📐 Mover p/ Pranchas' : '🔩 Mover p/ Suportes'}</button>
              <button type="button" class="pv-btn" id="pvBtnChillers" title="Configurar Prancha Típica de Chiller (14x: 7 Sul + 7 Norte) e Planta Geral" style="flex-shrink:0;" ${isSupportMode() ? 'hidden' : ''}>❄️ Modo Chiller</button>
              <button type="button" class="pv-btn pv-btn-copy" id="pvBtnCopyMode" title="Criar ou abrir uma cópia isolada para marcar tubos, suportes, válvulas e baixar sem mexer na marcação oficial" style="flex-shrink:0;">📋 Cópia / Rascunho</button>
              <button type="button" class="pv-btn" id="pvBtnDelPrancha" title="Excluir esta prancha" style="color:#b91c1c;border-color:#fca5a5;flex-shrink:0;" hidden>🗑️ Excluir PDF</button>
            </div>
            <div class="pv-tools-grp">
              <button type="button" class="pv-btn ${pranchaTool === 'mark' ? 'on' : ''}" id="pvBtnMark" title="Clique nas TAGs ou marcações para pintar status">🎨 Pintar TAG</button>
              <button type="button" class="pv-btn ${pranchaTool === 'pipe' ? 'on' : ''}" id="pvBtnPipe" title="Arraste reto ou clique ponto-a-ponto fazendo curvas (duplo clique / botão direito conclui)">${isSupportMode() ? '🖍️ Marcar Suporte' : '🖍️ Marcar Tubo'}</button>
              <button type="button" class="pv-btn ${pranchaTool === 'region' ? 'on' : ''}" id="pvBtnRegion" title="Arraste um retângulo para marcar uma região/cavalete inteiro">${isSupportMode() ? '⬜ Região Suporte' : '⬜ Cavalete'}</button>
              <button type="button" class="pv-btn ${pranchaTool === 'text' ? 'on' : ''}" id="pvBtnText" title="Clique em qualquer ponto da planta para escrever uma anotação livre (funciona no projeto oficial e na cópia)">📝 Texto</button>
              <button type="button" class="pv-btn" id="pvBtnUndo" title="Desfazer última marcação (Ctrl+Z)">↩️ Desfazer</button>
              <button type="button" class="pv-btn" id="pvBtnClearMk" title="Limpar todas as marcações de tubos desta prancha">🧹</button>
              <button type="button" class="pv-btn ${pranchaShowHotspots ? 'on' : ''}" id="pvBtnTags" title="Alternar: Realce limpo no texto → Etiquetas → Ocultar">${!pranchaShowHotspots ? '🏷️ TAGs: Off' : (pranchaTagStyle === 'clean' ? '🏷️ Realce Limpo' : '🏷️ Etiquetas')}</button>
              <button type="button" class="pv-btn" id="pvBtnZOut" title="Diminuir zoom">−</button>
              <span id="pvZoomLbl" class="pv-zoom-lbl">100%</span>
              <button type="button" class="pv-btn" id="pvBtnZIn" title="Aumentar zoom">+</button>
              <button type="button" class="pv-btn" id="pvBtnFit" title="Ajustar prancha na tela">⊞ Ajustar</button>
              <button type="button" class="pv-btn" id="pvBtnExportPng" title="Baixar esta planta pintada em alta resolução (PNG) com legenda e filtros atuais">🖼️ Planta PNG</button>
              <button type="button" class="pv-btn" id="pvBtnExportPdf" title="Baixar esta planta pintada em alta resolução (PDF) com legenda e filtros atuais">📕 Planta PDF</button>
              <button type="button" class="pv-btn" id="pvBtnExportReport" title="Gerar relatório executivo (PDF / Excel) com a planta pintada e tabela de TAGs">📄 Relatório</button>
              <button type="button" class="pv-btn" id="pvBtnSide" title="Recolher ou expandir painel lateral de TAGs">${sideCollapsed ? '◀ TAGs' : 'Ocultar ▶'}</button>
            </div>
          </div>

          <div id="pvVistasBar" class="pv-vistas-bar"></div>
          <div id="pvCopyBanner" class="pv-copy-banner" hidden></div>
          <div id="pvChillerBar" class="pv-chiller-bar" hidden></div>

          <div id="pvMarkBar" class="pv-mark-bar" ${pranchaTool !== 'pan' ? '' : 'hidden'}>
            <span id="pvMarkBarHint">Cor do pincel:</span>
            <span id="pvMarkBarStatusGrp" class="pv-mark-bar-grp" ${pranchaTool === 'text' ? 'hidden' : ''}>
              <button type="button" data-pv-mst="installed-today" class="${pranchaMarkStatus === 'installed-today' ? 'on' : ''}">🔵 Inst. Hoje</button>
              <button type="button" data-pv-mst="installed-prev" class="${pranchaMarkStatus === 'installed-prev' ? 'on' : ''}">🟢 Instalado</button>
              <button type="button" data-pv-mst="received-today" class="${pranchaMarkStatus === 'received-today' ? 'on' : ''}">🟠 Rec. Hoje</button>
              <button type="button" data-pv-mst="received" class="${pranchaMarkStatus === 'received' ? 'on' : ''}">🟡 Recebido</button>
              <button type="button" data-pv-mst="rejected" class="${pranchaMarkStatus === 'rejected' ? 'on' : ''}">🔴 Reprovar</button>
              <button type="button" data-pv-mst="returned" class="${pranchaMarkStatus === 'returned' ? 'on' : ''}">↩️ Devolver</button>
              <button type="button" data-pv-mst="not-started" class="${pranchaMarkStatus === 'not-started' ? 'on' : ''}">⚪ Pendente</button>
              <span style="margin-left:8px;opacity:0.7;">| Espessura:</span>
              <button type="button" data-pv-thick="1.4" class="${pranchaPipeThickness === 1.4 ? 'on' : ''}" title="Ideal para tubos de 2&quot; e peças do cavalete">Fino (2")</button>
              <button type="button" data-pv-thick="2.8" class="${pranchaPipeThickness === 2.8 ? 'on' : ''}" title="Ideal para ramais de 4&quot; a 6&quot;">Médio (4–6")</button>
              <button type="button" data-pv-thick="4.8" class="${pranchaPipeThickness === 4.8 ? 'on' : ''}" title="Ideal para tronco principal 8&quot; a 14&quot;">Grosso (8–14")</button>
            </span>
            <span id="pvMarkBarTextGrp" class="pv-mark-bar-grp" ${pranchaTool === 'text' ? '' : 'hidden'}>
              ${TEXT_NOTE_COLORS.map(c => `<button type="button" class="pv-color-dot ${c.hex === pranchaTextColor ? 'on' : ''}" data-pv-tcolor="${c.hex}" style="background:${c.hex};" title="Cor: ${c.label}"></button>`).join('')}
              <span style="margin-left:8px;opacity:0.7;">| Tamanho:</span>
              <button type="button" data-pv-tsize="8" class="${pranchaTextSize <= 9 ? 'on' : ''}" title="Texto pequeno">Pequeno</button>
              <button type="button" data-pv-tsize="11" class="${pranchaTextSize > 9 && pranchaTextSize <= 13 ? 'on' : ''}" title="Texto médio">Médio</button>
              <button type="button" data-pv-tsize="16" class="${pranchaTextSize > 13 ? 'on' : ''}" title="Texto grande">Grande</button>
            </span>
          </div>

          <div id="pvViewport" class="pv-viewport ${pranchaTool !== 'pan' ? 'is-mark' : ''}">
            <div id="pvStage" class="pv-stage">
              <canvas id="pvCanvas"></canvas>
            </div>
            <canvas id="pvHiResCanvas" class="pv-hires-canvas"></canvas>
            <div id="pvHotspotsWrap" class="pv-hotspots-wrap">
              <svg id="pvMarkupSvg" class="pv-markup-svg" preserveAspectRatio="none"></svg>
              <div id="pvHotspots" class="pv-hotspots"></div>
              <div id="pvChillerPins" class="pv-chiller-pins" hidden></div>
            </div>
            <button type="button" id="pvEdgeLeft" class="pv-edge-toggle pv-edge-left" title="Recolher ou expandir menu lateral esquerdo"></button>
            <button type="button" id="pvEdgeRight" class="pv-edge-toggle pv-edge-right" title="Recolher ou expandir painel lateral de TAGs"></button>
            <button type="button" id="pvEdgeTop" class="pv-edge-toggle pv-edge-top" title="Recolher ou mostrar barras superiores"></button>
            <div class="pv-touch-zoom" aria-label="Controles de zoom">
              <button type="button" id="pvTouchZOut" title="Diminuir zoom">−</button>
              <span id="pvTouchZoomLbl">100%</span>
              <button type="button" id="pvTouchZIn" title="Aumentar zoom">+</button>
              <button type="button" id="pvTouchFit" title="Enquadrar prancha">⊞</button>
            </div>
            <div id="pvMarkupPopover" class="pv-mk-popover" hidden></div>
            <div id="pvTextEditorPop" class="pv-text-editor-pop" hidden></div>
            <div id="pvMsg" class="pv-msg">Carregando prancha…</div>
          </div>
          <div id="pvTagCard" class="pv-tag-card" hidden></div>
        </div>

        <aside class="pv-side">
          <div class="pv-side-head">
            <h4>${isSupportMode() ? '🔩 Suportes desta Prancha' : '🏷️ TAGs desta Prancha'}</h4>
            <div class="pv-side-head-actions">
              <button type="button" class="pv-btn small pv-btn-excel" id="pvBtnExportStatus" title="Baixar planilha Excel (.xlsx) com os status desta prancha (respeitando filtros ativos)">📊 Baixar Excel</button>
              <button type="button" class="pv-btn small primary" id="pvBtnImportAll" title="${isSupportMode() ? 'Cadastrar todos os suportes desta prancha na Lista de Suportes' : 'Cadastrar todas as TAGs desta prancha no Controle de Spools'}">${isSupportMode() ? '📥 Enviar p/ Lista Suportes' : '📥 Cadastrar TAGs'}</button>
            </div>
          </div>
          <div id="pvTagsKpi" class="pv-tags-kpi"></div>
          <div class="pv-side-filters">
            <input type="search" id="pvTagSearch" placeholder="Buscar TAG (ex: 1205)..." value="${escHtml(pranchaTagSearch)}">
            <select id="pvStatusFilter" title="Filtra a lista E a pintura na prancha por status">
              <option value="all" ${pranchaStatusFilter === 'all' ? 'selected' : ''}>Todos status</option>
              <option value="installed-today" ${pranchaStatusFilter === 'installed-today' ? 'selected' : ''}>🔵 Instalado Hoje</option>
              <option value="installed" ${pranchaStatusFilter === 'installed' ? 'selected' : ''}>🟢 Instalado (Todos)</option>
              <option value="received" ${pranchaStatusFilter === 'received' ? 'selected' : ''}>🟡 Recebido</option>
              <option value="not-started" ${pranchaStatusFilter === 'not-started' ? 'selected' : ''}>⚪ Pendente</option>
              <option value="rejected" ${pranchaStatusFilter === 'rejected' ? 'selected' : ''}>🔴 Reprovado</option>
              <option value="returned" ${pranchaStatusFilter === 'returned' ? 'selected' : ''}>↩️ Devolvido</option>
              <option value="unregistered" ${pranchaStatusFilter === 'unregistered' ? 'selected' : ''}>⬜ Sem cadastro</option>
            </select>
            <select id="pvKindFilter" title="Filtra na prancha: trechos retos, derivações/curvas ou cavaletes">
              <option value="all" ${pranchaKindFilter === 'all' ? 'selected' : ''}>Todos os tipos</option>
              <option value="straight" ${pranchaKindFilter === 'straight' ? 'selected' : ''}>📏 Só Retos</option>
              <option value="derivation" ${pranchaKindFilter === 'derivation' ? 'selected' : ''}>🔀 Só Derivações / Curvas</option>
              <option value="spools" ${pranchaKindFilter === 'spools' ? 'selected' : ''}>🧵 Só Spools (TAG)</option>
              <option value="cavalete" ${pranchaKindFilter === 'cavalete' ? 'selected' : ''}>⬜ Só Cavaletes</option>
            </select>
          </div>
          <div id="pvFilterCount" class="pv-filter-count"></div>
          <div id="pvTagsList" class="pv-tags-list"></div>
        </aside>
      </div>
    `;

    bindPranchaEvents();
    renderCopyBanner();
    const list = getActiveSheetList();
    if (!skipInitialLoad) {
      if (list.length) loadPrancha(list.some(p => p.id === activePranchaId) ? activePranchaId : list[0].id);
      else {
        renderPranchaSidebarList();
        renderEmptyPranchaState();
      }
    } else {
      renderPranchaSidebarList();
    }
  }

  function bindPranchaEvents() {
    bindViewportPanZoom();
    if ($('pvPranchaSelect')) {
      $('pvPranchaSelect').onchange = e => {
        if (isCopyMode()) {
          exitCopyMode({ silent: false, skipReload: true });
        }
        loadPrancha(e.target.value);
      };
    }
    if ($('pvBtnCopyMode')) {
      $('pvBtnCopyMode').onclick = () => openCopyModeModal();
    }
    if ($('pvBtnRenamePrancha')) {
      $('pvBtnRenamePrancha').onclick = () => renameProjectDoc(activePranchaId);
    }
    if ($('pvBtnPrintPrancha')) {
      $('pvBtnPrintPrancha').onclick = () => printProjectDocPdf(activePranchaId);
    }
    if ($('pvBtnDownloadPrancha')) {
      $('pvBtnDownloadPrancha').onclick = () => downloadProjectDocPdf(activePranchaId);
    }
    if ($('pvBtnReplaceRev')) {
      $('pvBtnReplaceRev').onclick = () => $('pvReplaceRevInput')?.click();
    }
    if ($('pvReplaceRevInput')) {
      $('pvReplaceRevInput').onchange = e => {
        const f = e.target.files?.[0];
        if (f && activePranchaId) replaceDocRevision(activePranchaId, f);
        e.target.value = '';
      };
    }
    if ($('pvBtnMoveCat')) {
      $('pvBtnMoveCat').onclick = () => toggleCustomDocCategory(activePranchaId);
    }
    if ($('pvBtnChillers')) {
      $('pvBtnChillers').onclick = () => openChillerConfigModal();
    }
    if ($('pvBtnDelPrancha')) {
      $('pvBtnDelPrancha').onclick = () => deleteCustomDoc(activePranchaId);
    }
    if ($('pvBtnFit')) {
      $('pvBtnFit').onclick = () => {
        pranchaActiveVistaId = 'geral';
        document.querySelectorAll('[data-pv-vista]').forEach(b => b.classList.toggle('on', b.dataset.pvVista === 'geral'));
        fitPranchaToViewport();
      };
    }
    if ($('pvBtnZIn')) $('pvBtnZIn').onclick = () => zoomPranchaAt(pranchaZoom * 1.4);
    if ($('pvBtnZOut')) $('pvBtnZOut').onclick = () => zoomPranchaAt(pranchaZoom / 1.4);
    if ($('pvTouchZIn')) $('pvTouchZIn').onclick = () => zoomPranchaAt(pranchaZoom * 1.45);
    if ($('pvTouchZOut')) $('pvTouchZOut').onclick = () => zoomPranchaAt(pranchaZoom / 1.45);
    if ($('pvTouchFit')) {
      $('pvTouchFit').onclick = () => {
        pranchaActiveVistaId = 'geral';
        document.querySelectorAll('[data-pv-vista]').forEach(b => b.classList.toggle('on', b.dataset.pvVista === 'geral'));
        fitPranchaToViewport();
      };
    }
    if ($('pvBtnTags')) {
      $('pvBtnTags').onclick = () => {
        // Cicla entre: Realce Limpo -> Etiquetas -> Oculto
        if (pranchaShowHotspots && pranchaTagStyle === 'clean') {
          pranchaTagStyle = 'pill';
        } else if (pranchaShowHotspots && pranchaTagStyle === 'pill') {
          pranchaShowHotspots = false;
        } else {
          pranchaShowHotspots = true;
          pranchaTagStyle = 'clean';
        }
        $('pvBtnTags').classList.toggle('on', pranchaShowHotspots);
        $('pvBtnTags').textContent = !pranchaShowHotspots
          ? '🏷️ TAGs: Off'
          : (pranchaTagStyle === 'clean' ? '🏷️ Realce Limpo' : '🏷️ Etiquetas');
        renderPranchaHotspots();
      };
    }
    const setPranchaTool = (tool) => {
      draftShape = null;
      closeInlineTextNoteEditor();
      pranchaTool = (pranchaTool === tool) ? 'pan' : tool;
      pranchaMarkMode = pranchaTool === 'mark';
      $('pvBtnMark')?.classList.toggle('on', pranchaTool === 'mark');
      $('pvBtnPipe')?.classList.toggle('on', pranchaTool === 'pipe');
      $('pvBtnRegion')?.classList.toggle('on', pranchaTool === 'region');
      $('pvBtnText')?.classList.toggle('on', pranchaTool === 'text');
      if ($('pvMarkBar')) $('pvMarkBar').hidden = pranchaTool === 'pan';
      if ($('pvMarkBarStatusGrp')) $('pvMarkBarStatusGrp').hidden = pranchaTool === 'text';
      if ($('pvMarkBarTextGrp')) $('pvMarkBarTextGrp').hidden = pranchaTool !== 'text';
      if ($('pvViewport')) {
        $('pvViewport').classList.toggle('is-mark', pranchaTool !== 'pan');
        $('pvViewport').classList.toggle('is-text-tool', pranchaTool === 'text');
      }
      const hint = $('pvMarkBarHint');
      if (hint) {
        if (pranchaTool === 'pipe') hint.textContent = '🖍️ Arraste reto ou clique nas curvas (duplo clique conclui):';
        else if (pranchaTool === 'region') hint.textContent = '⬜ Arraste um retângulo sobre o cavalete inteiro:';
        else if (pranchaTool === 'text') hint.textContent = '📝 Clique em qualquer ponto da planta para escrever:';
        else hint.textContent = '🎨 Clique em qualquer TAG ou tubo pintado:';
      }
      if (pranchaTool === 'pipe') setStatusMsg('Modo Marcar Tubo: arraste de ponto a ponto (reto) OU clique em cada curva e dê duplo clique / botão direito / Enter para concluir.');
      else if (pranchaTool === 'region') setStatusMsg('Modo Cavalete inteiro: arraste um retângulo sobre o cavalete do equipamento (ex.: CRAH, Fan Wall).');
      else if (pranchaTool === 'text') setStatusMsg('Modo Texto ativo: clique em qualquer lugar da planta para escrever. Arraste textos existentes para mover.');
      else if (pranchaTool === 'mark') setStatusMsg('Modo Pintar TAG ativo: clique em qualquer TAG ou marcação para aplicar status.');
      else setStatusMsg('Modo Navegação (arraste para mover, bolinha do mouse para zoom).');
      renderPranchaMarkups();
    };
    if ($('pvBtnMark')) $('pvBtnMark').onclick = () => setPranchaTool('mark');
    if ($('pvBtnPipe')) $('pvBtnPipe').onclick = () => setPranchaTool('pipe');
    if ($('pvBtnRegion')) $('pvBtnRegion').onclick = () => setPranchaTool('region');
    if ($('pvBtnText')) $('pvBtnText').onclick = () => setPranchaTool('text');
    document.querySelectorAll('[data-pv-tcolor]').forEach(btn => {
      btn.onclick = () => {
        pranchaTextColor = btn.dataset.pvTcolor || '#dc2626';
        document.querySelectorAll('[data-pv-tcolor]').forEach(b => b.classList.toggle('on', b.dataset.pvTcolor === pranchaTextColor));
        if (pranchaSelectedMarkupId) {
          const m = getActiveMarkupsStore()[pranchaSelectedMarkupId];
          if (m && m.kind === 'text') {
            m.color = pranchaTextColor;
            m.updatedAt = new Date().toISOString();
            persistActiveMarkups();
            renderPranchaMarkups();
          }
        }
      };
    });
    document.querySelectorAll('[data-pv-tsize]').forEach(btn => {
      btn.onclick = () => {
        pranchaTextSize = parseFloat(btn.dataset.pvTsize) || 11;
        document.querySelectorAll('[data-pv-tsize]').forEach(b => b.classList.toggle('on', parseFloat(b.dataset.pvTsize) === pranchaTextSize));
        if (pranchaSelectedMarkupId) {
          const m = getActiveMarkupsStore()[pranchaSelectedMarkupId];
          if (m && m.kind === 'text') {
            m.fontSize = pranchaTextSize;
            m.updatedAt = new Date().toISOString();
            persistActiveMarkups();
            renderPranchaMarkups();
          }
        }
      };
    });
    if ($('pvBtnUndo')) $('pvBtnUndo').onclick = undoLastMarkup;
    if ($('pvBtnClearMk')) $('pvBtnClearMk').onclick = clearAllPranchaMarkups;
    document.querySelectorAll('[data-pv-mst]').forEach(btn => {
      btn.onclick = () => {
        pranchaMarkStatus = btn.dataset.pvMst;
        document.querySelectorAll('[data-pv-mst]').forEach(b => b.classList.toggle('on', b.dataset.pvMst === pranchaMarkStatus));
        // Se já houver uma marcação desenhada (tubo/cavalete) selecionada na prancha, aplica o novo status nela!
        if (pranchaSelectedMarkupId && getActiveMarkupsStore()[pranchaSelectedMarkupId]) {
          updateMarkupStatus(pranchaSelectedMarkupId, pranchaMarkStatus);
          return;
        }
        // Sempre garante o modo Pintar TAG ativo ao escolher uma cor de pincel na barra superior
        // (evita ficar em modo navegação e não pintar ao clicar na TAG desejada)
        if (pranchaTool === 'pan') {
          setPranchaTool('mark');
        }
        const metaKey = pranchaMarkStatus === 'installed-prev' ? 'installed' : pranchaMarkStatus;
        const meta = STATUS_META[metaKey] || STATUS_META['installed-today'];
        setStatusMsg(`Pincel: ${meta.icon} ${pranchaMarkStatus === 'installed-prev' ? 'Instalado (Anterior)' : meta.label} · Clique nas TAGs para aplicar.`);
      };
    });
    document.querySelectorAll('[data-pv-thick]').forEach(btn => {
      btn.onclick = () => {
        pranchaPipeThickness = parseFloat(btn.dataset.pvThick) || 2.2;
        document.querySelectorAll('[data-pv-thick]').forEach(b => b.classList.toggle('on', parseFloat(b.dataset.pvThick) === pranchaPipeThickness));
        setStatusMsg(`Espessura do marca-texto ajustada para ${btn.textContent}.`);
      };
    });
    const refreshEdgeToggles = () => {
      const leftBtn = $('pvEdgeLeft');
      const rightBtn = $('pvEdgeRight');
      const topBtn = $('pvEdgeTop');
      const sideBtn = $('pvBtnSide');
      const leftCollapsed = document.body.classList.contains('sidebar-collapsed');
      if (leftBtn) {
        leftBtn.textContent = leftCollapsed ? '▶ Menu' : '◀';
        leftBtn.title = leftCollapsed ? 'Expandir menu lateral esquerdo' : 'Recolher menu lateral esquerdo';
      }
      if (rightBtn) {
        rightBtn.textContent = sideCollapsed ? '◀ TAGs' : '▶';
        rightBtn.title = sideCollapsed ? 'Expandir painel de TAGs' : 'Recolher painel de TAGs';
      }
      if (sideBtn) {
        sideBtn.textContent = sideCollapsed ? '◀ TAGs' : 'Ocultar ▶';
      }
      if (topBtn) {
        topBtn.textContent = barsCollapsed ? '▼ Mostrar barras' : '▲';
        topBtn.title = barsCollapsed ? 'Mostrar barras de ferramentas e vistas' : 'Recolher barras superiores para limpar visualização';
      }
    };
    const adjustViewportAfterLayout = () => {
      setTimeout(() => {
        if (pranchaActiveVistaId === 'geral') fitPranchaToViewport();
        else scheduleHiResViewportRender();
      }, 70);
    };
    const toggleRightSide = (forceState = null) => {
      sideCollapsed = typeof forceState === 'boolean' ? forceState : !sideCollapsed;
      safeLocalSet('obraflow_proj_side_collapsed_v1', String(sideCollapsed));
      $('pvPranchaLayout')?.classList.toggle('side-collapsed', sideCollapsed);
      refreshEdgeToggles();
      adjustViewportAfterLayout();
    };
    const toggleLeftSidebar = (forceState = null) => {
      const next = typeof forceState === 'boolean' ? forceState : !document.body.classList.contains('sidebar-collapsed');
      document.body.classList.toggle('sidebar-collapsed', next);
      if (typeof updateAppShellAccess === 'function') updateAppShellAccess();
      refreshEdgeToggles();
      adjustViewportAfterLayout();
    };
    const toggleTopBars = (forceState = null) => {
      barsCollapsed = typeof forceState === 'boolean' ? forceState : !barsCollapsed;
      $('pvShell')?.classList.toggle('bars-collapsed', barsCollapsed);
      const cleanBtn = $('pvCleanView');
      if (cleanBtn) cleanBtn.textContent = barsCollapsed ? '👁️ Mostrar barras' : '✨ Limpar tela';
      refreshEdgeToggles();
      adjustViewportAfterLayout();
    };
    if ($('pvBtnSide')) $('pvBtnSide').onclick = () => toggleRightSide();
    if ($('pvBtnExportPng')) $('pvBtnExportPng').onclick = () => downloadPaintedPranchaPng();
    if ($('pvBtnExportPdf')) $('pvBtnExportPdf').onclick = () => downloadPaintedPranchaPdf();
    if ($('pvBtnExportReport')) $('pvBtnExportReport').onclick = () => openPaintedPranchaReport();
    if ($('pvEdgeRight')) $('pvEdgeRight').onclick = () => toggleRightSide();
    if ($('pvEdgeLeft')) $('pvEdgeLeft').onclick = () => toggleLeftSidebar();
    if ($('pvEdgeTop')) $('pvEdgeTop').onclick = () => toggleTopBars();
    if ($('pvCleanView')) {
      $('pvCleanView').onclick = () => {
        const cleanOn = !barsCollapsed;
        toggleTopBars(cleanOn);
        toggleRightSide(cleanOn);
        if (!isFullscreen && window.innerWidth > 1024) toggleLeftSidebar(cleanOn);
      };
    }
    refreshEdgeToggles();
    if ($('pvTagSearch')) {
      $('pvTagSearch').oninput = e => {
        pranchaTagSearch = e.target.value;
        renderPranchaTagsPanel();
      };
      $('pvTagSearch').addEventListener('keydown', e => {
        if (e.key === 'Enter' && pranchaTagSearch.trim()) {
          focusTagOnPrancha(pranchaTagSearch.trim());
        }
      });
    }
    if ($('pvStatusFilter')) {
      $('pvStatusFilter').onchange = e => {
        pranchaStatusFilter = e.target.value;
        renderPranchaHotspots();
        renderPranchaMarkups();
        renderPranchaTagsPanel();
      };
    }
    if ($('pvKindFilter')) {
      $('pvKindFilter').onchange = e => {
        pranchaKindFilter = e.target.value;
        renderPranchaHotspots();
        renderPranchaMarkups();
        renderPranchaTagsPanel();
        // Ao filtrar Retos ou Derivações em Tubos, lê o BOM de todos os Cadernos de Fabricação vinculados à prancha (com cache local!)
        ensurePranchaCadernosScanned();
      };
    }
    if ($('pvBtnImportAll')) {
      $('pvBtnImportAll').onclick = importAllPranchaTagsToSpools;
    }
    if ($('pvBtnExportStatus')) {
      $('pvBtnExportStatus').onclick = exportPranchaStatusExcel;
    }
  }

  function bindCadernoEvents() {
    if ($('pvCadSelect')) {
      $('pvCadSelect').onchange = e => loadCaderno(e.target.value);
    }
    if ($('pvBtnRenameCad')) {
      $('pvBtnRenameCad').onclick = () => renameProjectDoc(activeCadernoId);
    }
    if ($('pvBtnPrintCadPage')) {
      $('pvBtnPrintCadPage').onclick = () => printCadernoCurrentPage();
    }
    if ($('pvBtnPrintCadAll')) {
      $('pvBtnPrintCadAll').onclick = () => printProjectDocPdf(activeCadernoId);
    }
    if ($('pvBtnDownloadCad')) {
      $('pvBtnDownloadCad').onclick = () => downloadProjectDocPdf(activeCadernoId);
    }
    if ($('pvBtnAppendCad')) {
      $('pvBtnAppendCad').onclick = () => $('pvAppendCadInput')?.click();
    }
    if ($('pvAppendCadInput')) {
      $('pvAppendCadInput').onchange = e => {
        if (e.target.files?.length && activeCadernoId) {
          appendPdfsToCaderno(activeCadernoId, e.target.files);
        }
        e.target.value = '';
      };
    }
    if ($('pvBtnDelCad')) {
      $('pvBtnDelCad').onclick = () => deleteCustomDoc(activeCadernoId);
    }
    if ($('pvCadImportSup')) {
      $('pvCadImportSup').onclick = importAllCadernoSupports;
    }
    if ($('pvCadImportSpools')) {
      $('pvCadImportSpools').onclick = async () => {
        const cad = getCadernosList().find(c => c.id === activeCadernoId);
        if (!cad) return;
        const res = await importSpoolsFromDocs([cad], msg => setStatusMsg(msg));
        if (res && (res.added > 0 || res.updated > 0)) {
          const keptMsg = res.preserved > 0 ? ` (${res.preserved} já cadastrados mantiveram o status)` : '';
          setStatusMsg(`✅ ${res.added} spool(s) cadastrado(s) do caderno ${cad.code}${keptMsg}!`);
          if (typeof toast === 'function') toast(`✅ ${res.added} spool(s) cadastrado(s) do caderno${keptMsg}!`);
        } else if (res && res.preserved > 0) {
          setStatusMsg(`✅ Caderno lido: todos os ${res.preserved} spools já estavam cadastrados.`);
          if (typeof toast === 'function') toast(`Todos os ${res.preserved} spools deste caderno já estão cadastrados.`);
        } else if (typeof toast === 'function') {
          toast('Nenhum spool encontrado neste caderno.', true);
        }
      };
    }
    if ($('pvCadPrev')) {
      $('pvCadPrev').onclick = () => {
        if (cadernoPageNum > 1) {
          cadernoPageNum--;
          renderCadernoPage(getCadernosList().find(c => c.id === activeCadernoId));
        }
      };
    }
    if ($('pvCadNext')) {
      $('pvCadNext').onclick = () => {
        if (cadernoPageNum < cadernoNumPages) {
          cadernoPageNum++;
          renderCadernoPage(getCadernosList().find(c => c.id === activeCadernoId));
        }
      };
    }
    if ($('pvCadZIn')) {
      $('pvCadZIn').onclick = () => {
        cadernoZoom = Math.min(5.0, +(cadernoZoom * 1.28).toFixed(2));
        renderCadernoPage(getCadernosList().find(c => c.id === activeCadernoId));
      };
    }
    if ($('pvCadZOut')) {
      $('pvCadZOut').onclick = () => {
        cadernoZoom = Math.max(0.5, +(cadernoZoom / 1.28).toFixed(2));
        renderCadernoPage(getCadernosList().find(c => c.id === activeCadernoId));
      };
    }
    const doSearch = async () => {
      const val = String($('pvCadTagInput')?.value || '').trim();
      if (!val || !cadernoPdfDoc) return;
      const cad = getCadernosList().find(c => c.id === activeCadernoId);
      if (!cad) return;
      const pg = await findTagPageInCaderno(cad, cadernoPdfDoc, val);
      setBusy('');
      if (pg) {
        cadernoPageNum = pg;
        await renderCadernoPage(cad);
        if (typeof toast === 'function') toast(`TAG ${val} encontrada na página ${pg}!`);
      } else {
        // Tenta achar em outro caderno do mesmo DH
        const otherCad = findCadernoForTag(val);
        if (otherCad && otherCad.id !== cad.id) {
          await loadCaderno(otherCad.id, val);
        } else if (typeof toast === 'function') {
          toast(`TAG ${val} não encontrada neste caderno.`, true);
        }
      }
    };
    if ($('pvCadTagGo')) $('pvCadTagGo').onclick = doSearch;
    if ($('pvCadTagInput')) {
      $('pvCadTagInput').addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); doSearch(); }
      });
    }
  }

  async function switchDh(dhId) {
    if (isCopyMode()) {
      exitCopyMode({ silent: false, skipReload: true });
    }
    activeDhId = dhId;
    safeLocalSet('obraflow_proj_dh_v1', dhId);
    activePranchaId = null;
    activeCadernoId = null;
    await ensureManifest(dhId);
    const entry = getActiveDhEntry();
    // Se o DH só tiver planta 3D (ex: DH 07), muda para 3D automaticamente; se tiver pranchas, abre Pranchas
    if (activeMode !== '3d' && !getPranchasList().length && entry?.planta3dId) {
      activeMode = '3d';
    } else if (activeMode === '3d' && !entry?.planta3dId && getPranchasList().length) {
      activeMode = 'pranchas';
    }
    safeLocalSet('obraflow_proj_mode_v1', activeMode);
    if ($('pvDhSelect')) $('pvDhSelect').value = dhId;
    renderShellBody();
    updateManagePdfsBadge();
    if (typeof window.spoolWaitChillersIdb === 'function') {
      window.spoolWaitChillersIdb().then(() => {
        if (isSheet2dMode()) refreshSpoolVisuals();
      }).catch(() => { });
    }
    if (!markupsLoadedRemote) pullMarkupsRemote();
    if (!chillerLoadedRemote) pullChillerConfigRemote();
  }

  function switchMode(mode) {
    if (isCopyMode()) {
      exitCopyMode({ silent: false, skipReload: true });
    }
    activeMode = mode;
    if (barsCollapsed && mode !== 'pranchas' && mode !== 'suportes') {
      barsCollapsed = false;
      $('pvShell')?.classList.remove('bars-collapsed');
      if ($('pvCleanView')) $('pvCleanView').textContent = '✨ Limpar tela';
    }
    safeLocalSet('obraflow_proj_mode_v1', mode);
    renderShellBody();
    updateManagePdfsBadge();
    if (typeof window.spoolWaitChillersIdb === 'function') {
      window.spoolWaitChillersIdb().then(() => {
        if (isSheet2dMode()) refreshSpoolVisuals();
      }).catch(() => { });
    }
    if (!markupsLoadedRemote) pullMarkupsRemote();
    if (!chillerLoadedRemote) pullChillerConfigRemote();
  }

  function refreshSpoolVisuals() {
    invalidateSpoolLookupIndex();
    if (isSheet2dMode()) {
      autoEnsureAllChillerSpools(activeDhId, { silent: false });
      renderChillerBar();
      renderCopyBanner();
      renderPranchaHotspots();
      renderChillerGeneralPins();
      renderPranchaMarkups();
      renderPranchaTagsPanel();
      if (isCurrentPranchaTypical()) {
        const u = getActiveChillerUnit();
        const st = u ? computeChillerUnitStats(u.id, activeDhId) : null;
        if (u && st) {
          setStatusMsg(`❄️ ${u.label} (${u.id}) · 🟢 ${st.installed}/${st.total} instalados (${st.pct}%) · 🟡 ${st.received}/${st.total} recebidos (${st.receivedPct}%) · Pinte TAGs e tubos individualmente para este Chiller.`);
        }
      }
      if (pranchaSelectedTag) {
        const curPrancha = getActiveSheetList().find(p => p.id === activePranchaId);
        showTagInspectorCard(pranchaSelectedTag, curPrancha ? `${curPrancha.pavimento} · ${curPrancha.area}` : '');
      }
    } else if (isCadernoMode()) {
      const cad = getCadernosList().find(c => c.id === activeCadernoId);
      if (cad) renderCadernoPageTagsBar(cad);
    } else if (activeMode === '3d' && window.Planta3D && typeof window.Planta3D.refreshFromSpools === 'function') {
      window.Planta3D.refreshFromSpools();
    }
  }

  /* ================= API Pública ================= */
  function unmount() {
    isFullscreen = false;
    barsCollapsed = false;
    document.body.classList.remove('p3d-no-scroll');
    if (keyHandler) { window.removeEventListener('keydown', keyHandler); keyHandler = null; }
    if (window.Planta3D && typeof window.Planta3D.unmount === 'function') {
      window.Planta3D.unmount();
    }
    rootContainer = null;
  }

  async function mount(containerEl) {
    if (!containerEl) return;
    unmount();
    rootContainer = containerEl;

    await ensureCatalog();
    await loadCustomDocsFromIdb();
    await pullCustomDocsRemote({ silent: true }).catch(() => { });
    await ensureManifest(activeDhId);
    // Envia em segundo plano qualquer PDF salvo localmente no navegador para a nuvem (Supabase)
    if (navigator.onLine !== false) {
      syncCustomDocsWithCloud({ silent: true }).catch(() => { });
    }

    const dhs = catalog?.dhs || [];
    containerEl.innerHTML = `
      <div id="pvShell" class="pv-shell">
        <div class="pv-topbar">
          <div class="pv-top-left">
            <select id="pvDhSelect" class="pv-select dark" aria-label="Selecionar DH do projeto">
              ${dhs.map(d => `<option value="${escHtml(d.id)}" ${d.id === activeDhId ? 'selected' : ''}>🏗️ ${escHtml(d.label)}</option>`).join('')}
            </select>
            <div class="pv-mode-tabs" role="tablist">
              <button type="button" class="pv-mode-tab ${activeMode === 'pranchas' ? 'active' : ''}" data-pv-mode="pranchas">📐 Pranchas Tubos</button>
              <button type="button" class="pv-mode-tab ${activeMode === 'cadernos' ? 'active' : ''}" data-pv-mode="cadernos">📑 Cadernos Tubos</button>
              <button type="button" class="pv-mode-tab ${activeMode === 'suportes' ? 'active' : ''}" data-pv-mode="suportes">🔩 Pranchas Suportes</button>
              <button type="button" class="pv-mode-tab ${activeMode === 'cadernos-suporte' ? 'active' : ''}" data-pv-mode="cadernos-suporte">📋 Cadernos Suportes</button>
              <button type="button" class="pv-mode-tab ${activeMode === '3d' ? 'active' : ''}" data-pv-mode="3d">🧊 Maquete 3D</button>
            </div>
          </div>
          <div class="pv-top-right">
            <button type="button" class="pv-top-btn" id="pvOfflineCacheBtn" title="Baixar todas as pranchas e cadernos para uso sem internet">⬇️ Salvar Offline</button>
            <button type="button" class="pv-top-btn" id="pvManagePdfs" title="Ver, mover de aba ou excluir qualquer PDF">📂 Meus PDFs (${getAllManagedDocs().length})</button>
            <button type="button" class="pv-top-btn" id="pvUploadPdf" title="Enviar PDF de prancha ou caderno de qualquer DH">📤 Subir PDF</button>
            <input type="file" id="pvPdfInput" accept=".pdf" multiple hidden>
            <button type="button" class="pv-top-btn" id="pvCleanView" title="Recolher painéis laterais e barras superiores para visualização limpa">✨ Limpar tela</button>
            <button type="button" class="pv-top-btn primary" id="pvFullscreen">⛶ Tela cheia</button>
          </div>
        </div>
        <div id="pvBody" class="pv-body"></div>
        <div id="pvBusy" class="pv-busy" hidden>
          <div class="pv-busy-box">
            <div class="pv-spinner"></div>
            <span id="pvBusyTxt">Carregando…</span>
          </div>
        </div>
      </div>
    `;

    $('pvDhSelect').onchange = e => switchDh(e.target.value);
    containerEl.querySelectorAll('[data-pv-mode]').forEach(btn => {
      btn.onclick = () => switchMode(btn.dataset.pvMode);
    });
    if ($('pvOfflineCacheBtn')) {
      $('pvOfflineCacheBtn').onclick = () => precacheAllProjectsOffline({ silent: false });
    }
    if ($('pvManagePdfs')) $('pvManagePdfs').onclick = openManagePdfsModal;
    $('pvUploadPdf').onclick = () => $('pvPdfInput')?.click();
    $('pvPdfInput').onchange = e => {
      if (e.target.files?.length) handleCustomPdfUpload(e.target.files);
      e.target.value = '';
    };
    $('pvFullscreen').onclick = () => {
      isFullscreen = !isFullscreen;
      $('pvShell')?.classList.toggle('is-fullscreen', isFullscreen);
      document.body.classList.toggle('p3d-no-scroll', isFullscreen);
      $('pvFullscreen').textContent = isFullscreen ? '✕ Sair tela cheia' : '⛶ Tela cheia';
      if (isSheet2dMode()) {
        setTimeout(() => {
          if (pranchaActiveVistaId === 'geral') fitPranchaToViewport();
          else scheduleHiResViewportRender();
        }, 60);
      }
    };
    if ($('pvCleanView')) {
      $('pvCleanView').onclick = () => {
        if (!isSheet2dMode()) {
          const next = !document.body.classList.contains('sidebar-collapsed');
          document.body.classList.toggle('sidebar-collapsed', next);
          if (typeof updateAppShellAccess === 'function') updateAppShellAccess();
          return;
        }
        $('pvEdgeTop')?.click();
      };
    }

    keyHandler = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && isSheet2dMode()) {
        if (e.target && e.target.matches && e.target.matches('input,textarea')) return;
        e.preventDefault();
        undoLastMarkup();
        return;
      }
      if (draftShape && draftShape.kind === 'pipe' && isSheet2dMode()) {
        if (e.key === 'Enter') {
          e.preventDefault();
          const pts = draftShape.points.slice();
          draftShape = null;
          if (pts.length >= 2) commitDraftPipe(pts);
          else renderPranchaMarkups();
          return;
        }
        if (e.key === 'Backspace' && draftShape.points.length > 1) {
          e.preventDefault();
          draftShape.points.pop();
          renderPranchaMarkups();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          draftShape = null;
          renderPranchaMarkups();
          setStatusMsg('Traçado de tubo cancelado.');
          return;
        }
      }
      if (e.key === 'Escape' && barsCollapsed) {
        barsCollapsed = false;
        $('pvShell')?.classList.remove('bars-collapsed');
        if ($('pvCleanView')) $('pvCleanView').textContent = '✨ Limpar tela';
        if ($('pvEdgeTop')) $('pvEdgeTop').textContent = '▲';
        if (isSheet2dMode()) setTimeout(() => { if (pranchaActiveVistaId === 'geral') fitPranchaToViewport(); else scheduleHiResViewportRender(); }, 70);
        return;
      }
      if (e.key === 'Escape' && isFullscreen) {
        isFullscreen = false;
        $('pvShell')?.classList.remove('is-fullscreen');
        document.body.classList.remove('p3d-no-scroll');
        if ($('pvFullscreen')) $('pvFullscreen').textContent = '⛶ Tela cheia';
      }
    };
    window.addEventListener('keydown', keyHandler);

    renderShellBody();
    updateManagePdfsBadge();
    if (typeof window.spoolWaitChillersIdb === 'function') {
      window.spoolWaitChillersIdb().then(() => {
        if (isSheet2dMode()) refreshSpoolVisuals();
      }).catch(() => { });
    }
    refreshOfflineCacheStatus().then(st => {
      if (navigator.onLine !== false && !offlineCacheState.startedAuto && st.cached < st.total) {
        offlineCacheState.startedAuto = true;
        // Baixa silenciosamente em segundo plano para que o usuário tenha tudo pronto offline
        setTimeout(() => precacheAllProjectsOffline({ silent: true }), 1500);
      }
    }).catch(() => { });
    if (hasPendingMarkupsSync() && navigator.onLine !== false) syncMarkupsNow();
    else if (navigator.onLine !== false) pullMarkupsRemote();
    if (hasPendingChillerSync() && navigator.onLine !== false) syncChillerConfigNow();
    else if (!chillerLoadedRemote) pullChillerConfigRemote();
  }

  window.ProjetosVistas = {
    mount,
    unmount,
    refreshSpools: refreshSpoolVisuals,
    setMode: switchMode,
    syncMarkups: syncMarkupsNow,
    getPendingSyncCount: () => (hasPendingMarkupsSync() ? 1 : 0) + (hasPendingChillerSync() ? 1 : 0),
    precacheAllProjectsOffline,
    importAllProjectSupports,
    reconcileProjectSupports,
    importAllProjectSpools,
    importSpoolsFromDocs,
    downloadPaintedPranchaPng,
    downloadPaintedPranchaPdf,
    openPaintedPranchaReport,
    exportPranchaTableExcel,
    openCopyModeModal,
    openSupportTypeModal,
    closeSupportTypeModal,
    printCadernoCurrentPage,
    printCadernoPageByDoc,
    downloadCadernoPagePdf,
    printProjectDocPdf,
    async openSupportInCaderno(tag, dhCode = '') {
      if (typeof spoolSelectControlView === 'function' && (!rootContainer || !document.getElementById('pvShell'))) {
        spoolSelectControlView('planta3d');
        await new Promise(resolve => setTimeout(resolve, 120));
      }
      await ensureCatalog();
      const dhs = catalog?.dhs || [];
      if (dhCode) {
        const match = dhs.find(d => d.dhCode === dhCode);
        if (match) activeDhId = match.id;
      }
      if (activeDhId) await ensureManifest(activeDhId);
      if (!customDocs.length) {
        try { await loadCustomDocsFromIdb(); } catch (_) { }
        try { await pullCustomDocsRemote({ silent: true }); } catch (_) { }
      }
      activeMode = 'cadernos-suporte';
      await openCadernoAtTag(null, tag);
    },
    isMounted: () => !!rootContainer && !!document.getElementById('pvShell'),
    openTag(dhCode, tag) {
      const dhs = catalog?.dhs || [];
      const match = dhs.find(d => d.dhCode === dhCode);
      if (match) activeDhId = match.id;
      activeMode = 'pranchas';
      const chUnit = parseChillerUnitFromTag(tag);
      if (chUnit) {
        activeChillerUnitId = chUnit;
        safeLocalSet(CHILLER_ACTIVE_UNIT_KEY, chUnit);
        const cfg = getChillerConfig(activeDhId);
        if (cfg && cfg.typicalPranchaId) {
          loadPrancha(cfg.typicalPranchaId, stripTagInstanceSuffix(tag));
          return;
        }
      }
      const pr = findPranchaForTag(tag);
      if (pr) loadPrancha(pr.id, tag);
    }
  };
})();