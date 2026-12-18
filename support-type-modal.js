/* ==========================================================================
   SUPORTE TIPO MODAL — Conecta o clique nos códigos do painel
   "Tipos de Suportes e Quantidades por Setor" à janela de ficha + desenho
   da página do caderno em window.ProjetosVistas.openSupportTypeModal.
   ========================================================================== */
(function () {
  'use strict';

  function buildSupportTypeModalContext(code, sectorId = null) {
    const baseFn = typeof spoolSupportBaseCode === 'function'
      ? spoolSupportBaseCode
      : (v => String(v || '').trim().replace(/\s*#\d+$/, '').toUpperCase());
    const normDhFn = typeof normalizeDh === 'function'
      ? normalizeDh
      : (v => String(v || '').trim().toUpperCase());
    const srcFn = typeof spoolSupportSourceCode === 'function'
      ? spoolSupportSourceCode
      : (item => String(item?.cadernoCode || '').trim());

    const normCode = baseFn(code);
    const db = (typeof spoolSupportDb !== 'undefined' && Array.isArray(spoolSupportDb))
      ? spoolSupportDb
      : [];
    const activeDh = typeof spoolActiveDh !== 'undefined' ? spoolActiveDh : 'ALL';
    const byDh = db.filter(item => activeDh === 'ALL' || normDhFn(item.dh) === normDhFn(activeDh));
    const dhMatches = byDh.filter(item => baseFn(item.number) === normCode);
    const useSector = sectorId && sectorId !== 'all';
    const matches = useSector ? dhMatches.filter(item => item.area === sectorId) : dhMatches;
    const list = matches.length ? matches : dhMatches;

    let fixed = 0, movable = 0, pending = 0, received = 0, installed = 0, rejected = 0, returned = 0;
    const envSet = new Set();
    const cadSet = new Set();
    const dhSet = new Set();
    let sampleItem = null;

    list.forEach(item => {
      if (item.supportType === 'movable') movable += 1;
      else fixed += 1;
      const st = item.status || 'not-started';
      if (st === 'installed') installed += 1;
      else if (st === 'received') received += 1;
      else if (st === 'rejected') rejected += 1;
      else if (st === 'returned') returned += 1;
      else pending += 1;

      const sub = String(item.subArea || '').trim();
      if (sub) envSet.add(sub);
      const cad = srcFn(item);
      if (cad) cadSet.add(cad);
      if (item.dh) dhSet.add(normDhFn(item.dh));

      if (!sampleItem || (!sampleItem.cadernoPage && item.cadernoPage) || (!sampleItem.diameter && item.diameter)) {
        sampleItem = item;
      }
    });

    const sectorMeta = (useSector && typeof spoolGetSectorMeta === 'function')
      ? spoolGetSectorMeta(sectorId, byDh)
      : null;
    const dhCode = activeDh !== 'ALL'
      ? normDhFn(activeDh)
      : (dhSet.size === 1 ? Array.from(dhSet)[0] : '');
    const dhLabel = activeDh !== 'ALL'
      ? normDhFn(activeDh)
      : (dhSet.size ? Array.from(dhSet).join(', ') : 'Todos os DHs');

    return {
      code: normCode,
      sectorId: useSector ? sectorId : 'all',
      sectorName: sectorMeta ? sectorMeta.name : 'Todos os Setores',
      dhCode,
      dhLabel,
      total: list.length,
      dhTotal: dhMatches.length,
      fixed,
      movable,
      pending,
      received,
      installed,
      rejected,
      returned,
      environments: Array.from(envSet),
      cadernos: Array.from(cadSet),
      sampleItem
    };
  }

  function openSupportTypeInfo(code, sectorId = null) {
    if (!code || code === 'all') return;
    if (typeof window.ProjetosVistas?.openSupportTypeModal !== 'function') return;
    const ctx = buildSupportTypeModalContext(code, sectorId);
    window.ProjetosVistas.openSupportTypeModal(ctx.code, ctx);
  }

  window.spoolOpenSupportTypeInfo = openSupportTypeInfo;

  // Snapshot da página/tela anterior antes de abrir Projetos 2D/3D ou Caderno
  const RETURN_STATE_STORAGE_KEY = 'obraflow_pv_return_state_v1';
  let savedSupportsReturnState = null;
  let savedReturnState = null;
  let lastTrackedHash = (window.location.hash || '#dashboard').split('?')[0] || '#dashboard';
  let lastTrackedScrollY = 0;

  try {
    const rawSaved = sessionStorage.getItem(RETURN_STATE_STORAGE_KEY);
    if (rawSaved) savedReturnState = JSON.parse(rawSaved);
  } catch (_) { }

  function persistReturnState(state) {
    savedReturnState = state;
    try {
      if (state) sessionStorage.setItem(RETURN_STATE_STORAGE_KEY, JSON.stringify(state));
      else sessionStorage.removeItem(RETURN_STATE_STORAGE_KEY);
    } catch (_) { }
  }

  function getReturnButtonMeta(state) {
    const hashLabels = {
      '#dashboard': { label: '← Voltar ao Dashboard', title: 'Voltar para o Dashboard' },
      '#equipamentos': { label: '← Voltar às PTAs', title: 'Voltar para Controle de PTAs' },
      '#materiais': { label: '← Voltar aos Materiais', title: 'Voltar para Materiais e saídas' },
      '#checkin': { label: '← Voltar ao Check-in', title: 'Voltar para Check-in / Check-out' },
      '#radios': { label: '← Voltar aos Rádios', title: 'Voltar para Controle de rádios' },
      '#formularios': { label: '← Voltar aos Formulários', title: 'Voltar para Formulários' },
      '#empresas': { label: '← Voltar às Empresas', title: 'Voltar para Empresas & Efetivo' },
      '#usuarios': { label: '← Voltar aos Usuários', title: 'Voltar para Usuários & Aprovações' },
      '#relatorios': { label: '← Voltar aos Relatórios', title: 'Voltar para Relatórios' }
    };
    if (state && state.kind === 'supports') {
      return {
        label: '← Voltar aos Suportes',
        title: 'Voltar para a tela de Suportes mantendo todos os filtros ativos'
      };
    }
    if (state && state.kind === 'spools') {
      return {
        label: '← Voltar aos Spools',
        title: 'Voltar para a Lista de Spools mantendo filtros e posição'
      };
    }
    if (state && state.kind === 'hash' && state.hash) {
      return hashLabels[state.hash] || {
        label: '← Voltar',
        title: 'Voltar para a página anterior'
      };
    }
    return {
      label: '← Voltar aos Spools',
      title: 'Voltar para a Lista de Spools'
    };
  }

  function captureSupportsFilterState() {
    savedSupportsReturnState = {
      kind: 'supports',
      dh: typeof spoolActiveDh !== 'undefined' ? spoolActiveDh : 'ALL',
      sector: typeof spoolActiveSector !== 'undefined' ? spoolActiveSector : 'all',
      subArea: typeof spoolActiveSubArea !== 'undefined' ? spoolActiveSubArea : 'all',
      type: typeof spoolAuxTypeFilter !== 'undefined' ? spoolAuxTypeFilter : 'all',
      source: typeof spoolAuxSourceFilter !== 'undefined' ? spoolAuxSourceFilter : 'all',
      status: typeof spoolAuxStatusFilter !== 'undefined' ? spoolAuxStatusFilter : 'all',
      search: typeof spoolAuxSearchTerm !== 'undefined' ? spoolAuxSearchTerm : '',
      page: typeof spoolAuxPage !== 'undefined' ? spoolAuxPage : 1,
      scrollY: typeof window.scrollY === 'number' ? window.scrollY : 0,
      fromSupports: (typeof spoolControlView !== 'undefined' ? spoolControlView : '') === 'supports'
    };
    persistReturnState(savedSupportsReturnState);
  }

  function capturePreviousPageState(forcedOrigin = null) {
    const currentHash = (window.location.hash || '#dashboard').split('?')[0] || '#dashboard';
    const currentView = typeof spoolControlView !== 'undefined' ? spoolControlView : 'spools';

    if (forcedOrigin && forcedOrigin.kind === 'hash') {
      persistReturnState({
        kind: 'hash',
        hash: forcedOrigin.hash,
        scrollY: typeof forcedOrigin.scrollY === 'number' ? forcedOrigin.scrollY : 0
      });
      return;
    }

    if (currentHash !== '#spools') {
      persistReturnState({
        kind: 'hash',
        hash: currentHash,
        scrollY: typeof window.scrollY === 'number' ? window.scrollY : 0
      });
      return;
    }

    if (currentView === 'supports') {
      captureSupportsFilterState();
      return;
    }

    if (currentView === 'spools') {
      persistReturnState({
        kind: 'spools',
        dh: typeof spoolActiveDh !== 'undefined' ? spoolActiveDh : 'ALL',
        sector: typeof spoolActiveSector !== 'undefined' ? spoolActiveSector : 'all',
        subArea: typeof spoolActiveSubArea !== 'undefined' ? spoolActiveSubArea : 'all',
        scrollY: typeof window.scrollY === 'number' ? window.scrollY : 0
      });
    }
  }

  window.addEventListener('scroll', () => {
    const currentHash = (window.location.hash || '#dashboard').split('?')[0] || '#dashboard';
    if (currentHash !== '#spools' || (typeof spoolControlView !== 'undefined' && spoolControlView !== 'planta3d')) {
      lastTrackedScrollY = typeof window.scrollY === 'number' ? window.scrollY : 0;
    }
  }, { passive: true });

  window.addEventListener('hashchange', () => {
    const nextHash = (window.location.hash || '#dashboard').split('?')[0] || '#dashboard';
    const currentView = typeof spoolControlView !== 'undefined' ? spoolControlView : 'spools';
    if (nextHash === '#spools' && lastTrackedHash && lastTrackedHash !== '#spools' && currentView === 'planta3d') {
      capturePreviousPageState({ kind: 'hash', hash: lastTrackedHash, scrollY: lastTrackedScrollY });
      setTimeout(ensureCadernoBackToSupportsButton, 80);
      setTimeout(ensureCadernoBackToSupportsButton, 280);
    }
    lastTrackedHash = nextHash;
  });

  function returnToSupportsWithFilters() {
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      try { document.exitFullscreen(); } catch (_) { }
    }
    const snap = savedSupportsReturnState || (savedReturnState && savedReturnState.kind === 'supports' ? savedReturnState : null);
    if (snap) {
      try {
        if (typeof spoolActiveDh !== 'undefined') spoolActiveDh = snap.dh;
        if (typeof spoolActiveSector !== 'undefined') spoolActiveSector = snap.sector;
        if (typeof spoolActiveSubArea !== 'undefined') spoolActiveSubArea = snap.subArea;
        if (typeof spoolAuxTypeFilter !== 'undefined') spoolAuxTypeFilter = snap.type;
        if (typeof spoolAuxSourceFilter !== 'undefined') spoolAuxSourceFilter = snap.source;
        if (typeof spoolAuxStatusFilter !== 'undefined') spoolAuxStatusFilter = snap.status;
        if (typeof spoolAuxSearchTerm !== 'undefined') spoolAuxSearchTerm = snap.search;
        if (typeof spoolAuxPage !== 'undefined') spoolAuxPage = snap.page;
        localStorage.setItem('obraflow_spool_active_dh', snap.dh);
        localStorage.setItem('obraflow_spool_active_sector', snap.sector);
        localStorage.setItem('obraflow_spool_active_subarea', snap.subArea);
      } catch (_) { }
    }
    if (typeof window.spoolSelectControlView === 'function') {
      window.spoolSelectControlView('supports');
    }
    if (snap && typeof snap.scrollY === 'number') {
      const y = snap.scrollY;
      requestAnimationFrame(() => {
        try { window.scrollTo({ top: y, behavior: 'auto' }); } catch (_) { window.scrollTo(0, y); }
      });
    }
  }

  function returnToPreviousPage() {
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      try { document.exitFullscreen(); } catch (_) { }
    }
    const snap = savedReturnState;
    if (snap && snap.kind === 'supports') {
      returnToSupportsWithFilters();
      return;
    }
    if (snap && snap.kind === 'hash' && snap.hash && snap.hash !== '#spools') {
      try {
        if (window.ProjetosVistas && typeof window.ProjetosVistas.unmount === 'function') {
          window.ProjetosVistas.unmount();
        }
        if (window.Planta3D && typeof window.Planta3D.unmount === 'function') {
          window.Planta3D.unmount();
        }
      } catch (_) { }
      window.location.hash = snap.hash;
      if (typeof snap.scrollY === 'number') {
        const y = snap.scrollY;
        requestAnimationFrame(() => {
          try { window.scrollTo({ top: y, behavior: 'auto' }); } catch (_) { window.scrollTo(0, y); }
        });
      }
      return;
    }
    if (snap && snap.kind === 'spools') {
      try {
        if (snap.dh && typeof spoolActiveDh !== 'undefined') {
          spoolActiveDh = snap.dh;
          localStorage.setItem('obraflow_spool_active_dh', snap.dh);
        }
        if (snap.sector && typeof spoolActiveSector !== 'undefined') {
          spoolActiveSector = snap.sector;
          localStorage.setItem('obraflow_spool_active_sector', snap.sector);
        }
        if (snap.subArea && typeof spoolActiveSubArea !== 'undefined') {
          spoolActiveSubArea = snap.subArea;
          localStorage.setItem('obraflow_spool_active_subarea', snap.subArea);
        }
      } catch (_) { }
    }
    if (typeof window.spoolSelectControlView === 'function') {
      window.spoolSelectControlView('spools');
    }
    if (snap && typeof snap.scrollY === 'number') {
      const y = snap.scrollY;
      requestAnimationFrame(() => {
        try { window.scrollTo({ top: y, behavior: 'auto' }); } catch (_) { window.scrollTo(0, y); }
      });
    }
  }

  window.spoolReturnToSupportsWithFilters = returnToSupportsWithFilters;
  window.spoolReturnToPreviousPage = returnToPreviousPage;

  function ensureCadernoBackToSupportsButton() {
    const topLeft = document.querySelector('#pvShell .pv-top-left');
    if (topLeft) {
      let btn = document.getElementById('pvBackToSupportsBtn');
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'pvBackToSupportsBtn';
        btn.className = 'pv-top-btn pv-back-supports-btn';
        topLeft.insertBefore(btn, topLeft.firstChild);
      }
      const meta = getReturnButtonMeta(savedReturnState);
      btn.title = meta.title;
      btn.textContent = meta.label;
      btn.onclick = returnToPreviousPage;
    }

    const topSupBtn = document.getElementById('pvTopSupBtn');
    if (topSupBtn && !topSupBtn.dataset.pvReturnBound) {
      topSupBtn.dataset.pvReturnBound = '1';
      topSupBtn.classList.add('pv-top-sup-return');
      topSupBtn.onclick = (ev) => {
        ev.preventDefault();
        returnToSupportsWithFilters();
      };
    }
  }

  // Envolve ProjetosVistas.openSupportInCaderno para salvar a página/filtros antes de ir ao Caderno
  if (window.ProjetosVistas && typeof window.ProjetosVistas.openSupportInCaderno === 'function') {
    const origOpenInCaderno = window.ProjetosVistas.openSupportInCaderno;
    window.ProjetosVistas.openSupportInCaderno = async function () {
      capturePreviousPageState();
      const res = await origOpenInCaderno.apply(this, arguments);
      setTimeout(ensureCadernoBackToSupportsButton, 60);
      setTimeout(ensureCadernoBackToSupportsButton, 260);
      return res;
    };
  }

  // Envolve ProjetosVistas.mount para sempre injetar/atualizar o botão de voltar no topo do Caderno/Projetos
  if (window.ProjetosVistas && typeof window.ProjetosVistas.mount === 'function') {
    const origMount = window.ProjetosVistas.mount;
    window.ProjetosVistas.mount = async function () {
      const res = await origMount.apply(this, arguments);
      ensureCadernoBackToSupportsButton();
      setTimeout(ensureCadernoBackToSupportsButton, 150);
      return res;
    };
  }

  // Captura a tela anterior sempre que o usuário entrar em "📐 Projetos 2D / 3D" (vindo de Spools ou Suportes)
  if (typeof window.spoolSelectControlView === 'function') {
    const origSelectControlView = window.spoolSelectControlView;
    window.spoolSelectControlView = function (view) {
      if (view === 'planta3d' && typeof spoolControlView !== 'undefined' && spoolControlView !== 'planta3d') {
        capturePreviousPageState();
      }
      const res = origSelectControlView.apply(this, arguments);
      if (view === 'planta3d') {
        setTimeout(ensureCadernoBackToSupportsButton, 80);
        setTimeout(ensureCadernoBackToSupportsButton, 300);
      }
      return res;
    };
  }

  function updateSummaryHintText() {
    const hint = document.querySelector('.spool-sup-summary-hint');
    if (hint) {
      hint.textContent = 'Clique em qualquer código para filtrar e abrir a ficha + página do caderno.';
    }
    ensureCadernoBackToSupportsButton();
  }

  // Atualiza o texto de ajuda no painel de tipos sempre que renderSpools rodar
  const origRenderSpools = window.renderSpools;
  if (typeof origRenderSpools === 'function') {
    window.renderSpools = function () {
      const res = origRenderSpools.apply(this, arguments);
      updateSummaryHintText();
      return res;
    };
  }

  // 1) Envolve spoolSelectAuxSectorAndType (chips de tipo por setor + células da matriz)
  const origSelectSectorAndType = window.spoolSelectAuxSectorAndType;
  if (typeof origSelectSectorAndType === 'function') {
    window.spoolSelectAuxSectorAndType = function (sectorId, code) {
      const prevSector = typeof spoolActiveSector !== 'undefined' ? spoolActiveSector : 'all';
      const prevType = typeof spoolAuxTypeFilter !== 'undefined' ? spoolAuxTypeFilter : 'all';
      const wasSelected = prevSector === sectorId && prevType === code;
      if (wasSelected && code && code !== 'all') {
        // Se já estava selecionado, mantém o filtro e abre direto a janela com a página do suporte
        openSupportTypeInfo(code, sectorId);
        return;
      }
      const res = origSelectSectorAndType.apply(this, arguments);
      if (code && code !== 'all') {
        openSupportTypeInfo(code, sectorId);
      }
      return res;
    };
  }

  // 2) Envolve spoolSetAuxTypeFilter (dropdown CÓDIGO (TIPO) + 1ª coluna da Tabela Matriz)
  const origSetAuxTypeFilter = window.spoolSetAuxTypeFilter;
  if (typeof origSetAuxTypeFilter === 'function') {
    window.spoolSetAuxTypeFilter = function (code) {
      const res = origSetAuxTypeFilter.apply(this, arguments);
      if (code && code !== 'all') {
        const curSec = typeof spoolActiveSector !== 'undefined' ? spoolActiveSector : 'all';
        openSupportTypeInfo(code, curSec === 'all' ? null : curSec);
      }
      return res;
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', updateSummaryHintText);
  } else {
    updateSummaryHintText();
  }
})();

