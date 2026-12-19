/* ==========================================================================
   RELATÓRIOS DE SUPORTES — PDF (IMPRESSÃO), EXCEL (.XLSX) E WHATSAPP
   Respeita todos os filtros ativos na aba Suportes (DH, Setor, Ambiente,
   Código, Caderno, Status e Busca) e gera relatórios executivos prontos.
   ========================================================================== */

(function () {
  function getActiveSupportContext() {
    if (typeof spoolSupportDb === 'undefined' || !Array.isArray(spoolSupportDb)) {
      return { all: [], byDh: [], locationItems: [], filtered: [], dhLabel: 'Todos os DHs', statusLabel: 'Todos os status' };
    }
    if (typeof spoolNormalizeSupportsInPlace === 'function') {
      spoolNormalizeSupportsInPlace();
    }
    const all = spoolSupportDb.slice();
    const activeDh = typeof spoolActiveDh !== 'undefined' ? spoolActiveDh : 'ALL';
    const activeSector = typeof spoolActiveSector !== 'undefined' ? spoolActiveSector : 'all';
    const activeSubArea = typeof spoolActiveSubArea !== 'undefined' ? spoolActiveSubArea : 'all';
    const sourceFilter = typeof spoolAuxSourceFilter !== 'undefined' ? spoolAuxSourceFilter : 'all';
    const typeFilter = typeof spoolAuxTypeFilter !== 'undefined' ? spoolAuxTypeFilter : 'all';
    const statusFilter = typeof spoolAuxStatusFilter !== 'undefined' ? spoolAuxStatusFilter : 'all';
    const searchTerm = typeof spoolAuxSearchTerm !== 'undefined' ? String(spoolAuxSearchTerm || '').trim().toLowerCase() : '';

    const byDh = all.filter(item => activeDh === 'ALL' || normalizeDh(item.dh) === normalizeDh(activeDh));
    const bySector = byDh.filter(item => activeSector === 'all' || item.area === activeSector);
    const bySub = bySector.filter(item => activeSubArea === 'all' || spoolTextKey(item.subArea) === spoolTextKey(activeSubArea));
    const bySource = bySub.filter(item => sourceFilter === 'all' || spoolSupportSourceCode(item) === sourceFilter);
    const locationItems = bySource.filter(item => typeFilter === 'all' || spoolSupportBaseCode(item.number) === typeFilter);

    const filtered = locationItems
      .filter(item => statusFilter === 'all' || (item.status || 'not-started') === statusFilter)
      .filter(item => {
        if (!searchTerm) return true;
        return [
          item.number, item.dh, item.sectorName, item.subArea,
          item.diameter, item.structure, item.fixation, item.cadernoCode,
          item.notes, item.statusReason, item.supportType
        ].some(v => String(v || '').toLowerCase().includes(searchTerm));
      })
      .sort((a, b) => spoolCollator.compare(String(a.number), String(b.number)));

    const dhLabel = activeDh === 'ALL' ? 'Todos os DHs' : normalizeDh(activeDh);
    const sectorMeta = activeSector === 'all'
      ? { name: 'Todos os Setores' }
      : (typeof spoolGetSectorMeta === 'function' ? spoolGetSectorMeta(activeSector, byDh) : { name: activeSector });
    const statusMeta = statusFilter !== 'all' && typeof spoolAssetStatusMeta === 'function'
      ? spoolAssetStatusMeta(statusFilter, 'support')
      : null;

    return {
      all,
      byDh,
      locationItems,
      filtered,
      activeDh,
      activeSector,
      activeSubArea,
      sourceFilter,
      typeFilter,
      statusFilter,
      searchTerm,
      dhLabel,
      sectorLabel: sectorMeta?.name || 'Todos os Setores',
      statusLabel: statusMeta ? statusMeta.label : 'Todos os status'
    };
  }

  function statusBadgeHtml(st) {
    const s = st || 'not-started';
    if (s === 'installed') return '<span class="badge st-inst">🟢 Instalado</span>';
    if (s === 'received') return '<span class="badge st-rec">🟡 Recebido</span>';
    if (s === 'rejected') return '<span class="badge st-rej">🔴 Reprovado</span>';
    if (s === 'returned') return '<span class="badge st-ret">↩️ Devolvido</span>';
    return '<span class="badge st-pend">⚪ Pendente</span>';
  }

  function statusTextLabel(st) {
    const s = st || 'not-started';
    if (s === 'installed') return 'Instalado';
    if (s === 'received') return 'Recebido';
    if (s === 'rejected') return 'Reprovado';
    if (s === 'returned') return 'Devolvido';
    return 'Pendente';
  }

  function fmtDateBr(raw) {
    if (!raw) return '—';
    const str = String(raw).trim();
    const m = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
    return str;
  }

  function escHtml(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function buildScopeItems(scope) {
    const ctx = getActiveSupportContext();
    if (scope === 'pending') {
      const items = ctx.locationItems.filter(it => (it.status || 'not-started') === 'not-started');
      return {
        ctx,
        items,
        title: 'RELATÓRIO DE SUPORTES PENDENTES',
        subtitle: `${ctx.dhLabel} · ${ctx.sectorLabel}${ctx.activeSubArea !== 'all' ? ` · ${ctx.activeSubArea}` : ''} · Apenas Pendentes (${items.length} un.)`
      };
    }
    if (scope === 'all') {
      return {
        ctx,
        items: ctx.byDh,
        title: 'RELATÓRIO GERAL DE SUPORTES',
        subtitle: `${ctx.dhLabel} · Todos os Setores · Cadastro Consolidado (${ctx.byDh.length} un.)`
      };
    }
    const parts = [ctx.dhLabel, ctx.sectorLabel];
    if (ctx.activeSubArea !== 'all') parts.push(ctx.activeSubArea);
    if (ctx.typeFilter !== 'all') parts.push(`Código ${ctx.typeFilter}`);
    if (ctx.sourceFilter !== 'all') parts.push(`Doc. ${ctx.sourceFilter}`);
    if (ctx.statusFilter !== 'all') parts.push(`Status: ${ctx.statusLabel}`);
    return {
      ctx,
      items: ctx.filtered,
      title: 'RELATÓRIO OPERACIONAL DE SUPORTES',
      subtitle: `${parts.join(' · ')} · ${ctx.filtered.length} suporte(s)`
    };
  }

  function openSupportReportModal() {
    const ctx = getActiveSupportContext();
    const pendCount = ctx.locationItems.filter(it => (it.status || 'not-started') === 'not-started').length;
    if (typeof modal !== 'function') {
      openSupportReportPDF('filtered');
      return;
    }
    modal(`
      <div style="max-width:560px;">
        ${modalHead('📊 Extrair Relatório de Suportes', 'Escolha o recorte e o formato (PDF para impressão/envio, Excel completo ou resumo para WhatsApp).')}
        <div class="modal-body" style="display:grid; gap:12px;">
          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:12px 14px; font-size:13px; color:#334155;">
            <strong>Filtro atual na tela:</strong> ${escHtml(ctx.dhLabel)} · ${escHtml(ctx.sectorLabel)} · ${escHtml(ctx.statusLabel)}
            <div style="margin-top:4px; color:#64748b; font-size:12px;">
              Filtrados: <strong>${ctx.filtered.length}</strong> · No local (todos status): <strong>${ctx.locationItems.length}</strong> · Pendentes no local: <strong>${pendCount}</strong>
            </div>
          </div>

          <div style="display:grid; gap:8px;">
            <strong style="font-size:12px; text-transform:uppercase; color:#64748b; letter-spacing:.04em;">1. Relatório em PDF (com logos, KPIs, resumo por setor e tabela)</strong>
            <button type="button" class="button button-dark" onclick="closeModal(); spoolOpenSupportReportPDF('filtered')" style="justify-content:space-between;">
              <span>🖨️ PDF — Filtro Atual (${ctx.filtered.length} suportes)</span>
              <small style="opacity:.8;">Com resumo + lista</small>
            </button>
            <button type="button" class="button button-outline" onclick="closeModal(); spoolOpenSupportReportPDF('pending')" style="justify-content:space-between;">
              <span>⚪ PDF — Somente Pendentes (${pendCount} suportes)</span>
              <small style="color:#64748b;">Ideal p/ cobrança/campo</small>
            </button>
            <button type="button" class="button button-outline" onclick="closeModal(); spoolOpenSupportReportPDF('all')" style="justify-content:space-between;">
              <span>📋 PDF — Geral Consolidado (${ctx.byDh.length} suportes)</span>
              <small style="color:#64748b;">Todos os status</small>
            </button>
          </div>

          <div style="display:grid; gap:8px; margin-top:4px;">
            <strong style="font-size:12px; text-transform:uppercase; color:#64748b; letter-spacing:.04em;">2. Planilha Excel (.xlsx) e WhatsApp</strong>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="button button-green" onclick="closeModal(); spoolExportSupportDetailedExcel('filtered')" style="flex:1; min-width:190px;">
                📥 Excel Completo (3 abas)
              </button>
              <button type="button" class="button button-outline" onclick="closeModal(); spoolCopySupportWhatsAppReport('filtered')" style="flex:1; min-width:190px;">
                📋 Copiar Resumo WhatsApp
              </button>
            </div>
          </div>
        </div>
        <div class="modal-footer" style="display:flex; justify-content:flex-end;">
          <button type="button" class="button button-outline compact" onclick="closeModal()">Fechar</button>
        </div>
      </div>
    `);
  }

  function openSupportReportPDF(scope = 'filtered') {
    const { items, title, subtitle } = buildScopeItems(scope);
    if (!items.length) {
      if (typeof toast === 'function') toast('Não há suportes neste filtro para gerar o relatório.', true);
      return;
    }

    const availableSectors = typeof spoolGetAvailableSectors === 'function' ? spoolGetAvailableSectors(items) : [];
    const summary = spoolBuildSupportSectorSummary(items, availableSectors);
    const t = summary.totals;
    const pctInst = t.total ? Math.round((t.installed / t.total) * 100) : 0;
    const pctRecOrInst = t.total ? Math.round(((t.installed + t.received) / t.total) * 100) : 0;
    const nowFormatted = new Date().toLocaleDateString('pt-BR') + ' às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const operator = (window.currentUser && window.currentUser.name) || 'Pedro Alves';

    const sectorRowsHtml = summary.sectors.map(sec => {
      const pInst = sec.total ? Math.round((sec.installed / sec.total) * 100) : 0;
      return `
        <tr>
          <td><strong>${escHtml(sec.name)}</strong></td>
          <td class="num"><strong>${sec.total}</strong></td>
          <td class="num">${sec.types.length}</td>
          <td class="num c-inst"><strong>${sec.installed}</strong></td>
          <td class="num c-rec">${sec.received}</td>
          <td class="num c-pend"><strong>${sec.pending}</strong></td>
          <td class="num">${sec.rejected}</td>
          <td class="num">${sec.returned}</td>
          <td class="num"><strong>${pInst}%</strong></td>
        </tr>
      `;
    }).join('');

    const typeRowsHtml = summary.allTypes.map(tp => {
      const secBreak = summary.sectors
        .map(sec => {
          const q = tp.bySector.get(sec.id) || 0;
          return q > 0 ? `${sec.name}: ${q}` : '';
        })
        .filter(Boolean)
        .join(' · ');
      const cls = tp.fixed && tp.movable ? 'Fixo / Móvel' : (tp.movable ? 'Móvel' : 'Fixo');
      return `
        <tr>
          <td><strong>${escHtml(tp.code)}</strong></td>
          <td>${cls}</td>
          <td class="num"><strong>${tp.total}</strong></td>
          <td class="num c-inst">${tp.installed}</td>
          <td class="num c-rec">${tp.received}</td>
          <td class="num c-pend"><strong>${tp.pending}</strong></td>
          <td style="font-size:10px; color:#475569;">${escHtml(secBreak || '—')}</td>
        </tr>
      `;
    }).join('');

    const detailRowsHtml = items.map(it => {
      const secName = typeof spoolSectorDisplayName === 'function' ? spoolSectorDisplayName(it) : (it.sectorName || it.area || '—');
      const srcDoc = typeof spoolSupportSourceCode === 'function' ? spoolSupportSourceCode(it) : (it.cadernoCode || '');
      const dt = it.status === 'installed'
        ? fmtDateBr(it.installedDate || it.statusDate)
        : (it.status === 'received' ? fmtDateBr(it.receivedDate || it.statusDate) : '—');
      return `
        <tr>
          <td><strong>${escHtml(it.number)}</strong></td>
          <td class="num">${escHtml(normalizeDh(it.dh))}</td>
          <td>${escHtml(secName)}${it.subArea ? `<div class="sub">${escHtml(it.subArea)}</div>` : ''}</td>
          <td>${escHtml(srcDoc || '—')}${it.cadernoPage ? ` <span class="sub">Pág. ${it.cadernoPage}</span>` : ''}</td>
          <td>${statusBadgeHtml(it.status)}</td>
          <td class="num">${escHtml(dt)}</td>
        </tr>
      `;
    }).join('');

    const baseHref = window.location.origin + window.location.pathname.replace(/[^/]*$/, '');
    const win = window.open('', '_blank');
    if (!win) {
      if (typeof toast === 'function') toast('Permita pop-ups no navegador para abrir o Relatório PDF.', true);
      return;
    }

    win.document.write(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <base href="${escHtml(baseHref)}" />
  <title>${escHtml(title)} — DataCenter Omnia (DC01)</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; background: #f1f5f9; }
    .no-print { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 18px; background: #0f172a; color: #fff; }
    .no-print .btns { display: flex; gap: 8px; flex-wrap: wrap; }
    .no-print button { border: 0; border-radius: 7px; padding: 8px 14px; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
    .btn-pdf { background: #10b981; color: #052e16; }
    .btn-toggle { background: #334155; color: #f8fafc; }
    .btn-close { background: #e2e8f0; color: #0f172a; }
    .sheet { max-width: 980px; margin: 16px auto; background: #fff; padding: 22px 26px; border-radius: 10px; box-shadow: 0 6px 24px rgba(15,23,42,.08); }
    .hdr { display: flex; align-items: center; justify-content: space-between; gap: 16px; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 14px; }
    .hdr img { height: 42px; object-fit: contain; }
    .hdr-mid { flex: 1; text-align: center; }
    .hdr-mid h1 { margin: 0; font-size: 16px; font-weight: 900; letter-spacing: .02em; }
    .hdr-mid p { margin: 3px 0 0; font-size: 11px; color: #475569; font-weight: 600; }
    .meta-row { display: flex; justify-content: space-between; font-size: 10.5px; color: #475569; margin-bottom: 12px; }
    .kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 16px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
    .kpi span { display: block; font-size: 10px; font-weight: 800; color: #64748b; text-transform: uppercase; }
    .kpi strong { display: block; font-size: 19px; font-weight: 900; margin-top: 2px; }
    .kpi small { font-size: 10px; color: #64748b; font-weight: 600; }
    .kpi.inst { background: #f0fdf4; border-color: #86efac; } .kpi.inst strong { color: #15803d; }
    .kpi.rec { background: #fffbeb; border-color: #fde68a; } .kpi.rec strong { color: #b45309; }
    .kpi.pend { background: #f8fafc; border-color: #94a3b8; } .kpi.pend strong { color: #334155; }
    .kpi.rej { background: #fef2f2; border-color: #fca5a5; } .kpi.rej strong { color: #b91c1c; }
    h2 { font-size: 13px; font-weight: 800; margin: 16px 0 8px; padding: 5px 10px; background: #f1f5f9; border-left: 4px solid #0f172a; border-radius: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; vertical-align: top; }
    th { background: #0f172a; color: #fff; font-weight: 800; font-size: 10.5px; }
    tfoot th { background: #e2e8f0; color: #0f172a; }
    .num { text-align: center; white-space: nowrap; }
    .c-inst { color: #15803d; } .c-rec { color: #b45309; } .c-pend { color: #334155; }
    .sub { font-size: 9.5px; color: #64748b; }
    .badge { display: inline-block; padding: 2px 7px; border-radius: 4px; font-weight: 800; font-size: 9.5px; white-space: nowrap; }
    .st-inst { background: #dcfce7; color: #15803d; border: 1px solid #86efac; }
    .st-rec { background: #fef9c3; color: #a16207; border: 1px solid #fde047; }
    .st-pend { background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; }
    .st-rej { background: #fee2e2; color: #b91c1c; border: 1px solid #fca5a5; }
    .st-ret { background: #ffedd5; color: #9a3412; border: 1px solid #fdba74; }
    .page-break { page-break-before: always; }
    @media print {
      body { background: #fff; }
      .no-print { display: none !important; }
      .sheet { margin: 0; padding: 0; box-shadow: none; max-width: none; }
      tr { page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="no-print">
    <div><strong>📊 ${escHtml(title)}</strong> · ${t.total} suportes · ${t.distinctTypes} tipos</div>
    <div class="btns">
      <button type="button" class="btn-toggle" id="toggleDetailBtn" onclick="toggleDetails()">🙈 Ocultar Lista Detalhada</button>
      <button type="button" class="btn-pdf" onclick="window.print()">🖨️ Imprimir / Salvar PDF</button>
      <button type="button" class="btn-close" onclick="window.close()">Fechar</button>
    </div>
  </div>
  <div class="sheet">
    <div class="hdr">
      <img src="./assets/heating-cooling-logo.png" alt="Heating Cooling" onerror="this.style.display='none'" />
      <div class="hdr-mid">
        <h1>${escHtml(title)}</h1>
        <p>${escHtml(subtitle)}</p>
      </div>
      <img src="./assets/afonso-franca-logo.png" alt="Afonso França" onerror="this.style.display='none'" />
    </div>
    <div class="meta-row">
      <span><strong>Obra:</strong> Data Center Omnia (DC01) · Refrigeração &amp; Tubulação</span>
      <span><strong>Emitido por:</strong> ${escHtml(operator)} · ${escHtml(nowFormatted)}</span>
    </div>

    <div class="kpis">
      <div class="kpi"><span>Total no Recorte</span><strong>${t.total}</strong><small>${t.distinctTypes} tipos · ${t.sectorCount} setor(es)</small></div>
      <div class="kpi inst"><span>🟢 Instalados</span><strong>${t.installed}</strong><small>${pctInst}% concluído</small></div>
      <div class="kpi rec"><span>🟡 Recebidos</span><strong>${t.received}</strong><small>${pctRecOrInst}% na obra (Rec.+Inst.)</small></div>
      <div class="kpi pend"><span>⚪ Pendentes</span><strong>${t.pending}</strong><small>${t.total ? Math.round((t.pending / t.total) * 100) : 0}% faltante</small></div>
      <div class="kpi rej"><span>🔴 Reprov. / ↩️ Dev.</span><strong>${t.rejected} / ${t.returned}</strong><small>Quarentena / Devolvidos</small></div>
    </div>

    <h2>1. Resumo por Setor</h2>
    <table>
      <thead>
        <tr>
          <th>Setor</th>
          <th class="num">Total</th>
          <th class="num">Tipos</th>
          <th class="num">Instalados</th>
          <th class="num">Recebidos</th>
          <th class="num">Pendentes</th>
          <th class="num">Reprov.</th>
          <th class="num">Devolv.</th>
          <th class="num">% Inst.</th>
        </tr>
      </thead>
      <tbody>${sectorRowsHtml}</tbody>
      <tfoot>
        <tr>
          <th>TOTAL GERAL</th>
          <th class="num">${t.total}</th>
          <th class="num">${t.distinctTypes}</th>
          <th class="num">${t.installed}</th>
          <th class="num">${t.received}</th>
          <th class="num">${t.pending}</th>
          <th class="num">${t.rejected}</th>
          <th class="num">${t.returned}</th>
          <th class="num">${pctInst}%</th>
        </tr>
      </tfoot>
    </table>

    <h2>2. Quantidades por Tipo de Suporte (${summary.allTypes.length} tipos)</h2>
    <table>
      <thead>
        <tr>
          <th>Código</th>
          <th>Tipo</th>
          <th class="num">Total</th>
          <th class="num">Instalados</th>
          <th class="num">Recebidos</th>
          <th class="num">Pendentes</th>
          <th>Distribuição por Setor</th>
        </tr>
      </thead>
      <tbody>${typeRowsHtml}</tbody>
    </table>

    <div id="detailSection" class="page-break">
      <h2>3. Relação Detalhada de Suportes (${items.length} itens)</h2>
      <table>
        <thead>
          <tr>
            <th>TAG / Suporte</th>
            <th class="num">DH</th>
            <th>Setor / Ambiente</th>
            <th>Caderno / Prancha</th>
            <th>Status</th>
            <th class="num">Data</th>
          </tr>
        </thead>
        <tbody>${detailRowsHtml}</tbody>
      </table>
    </div>
  </div>
  <script>
    function toggleDetails() {
      var el = document.getElementById('detailSection');
      var btn = document.getElementById('toggleDetailBtn');
      if (!el) return;
      var hidden = el.style.display === 'none';
      el.style.display = hidden ? '' : 'none';
      btn.textContent = hidden ? '🙈 Ocultar Lista Detalhada' : '👁️ Mostrar Lista Detalhada';
    }
  <\/script>
</body>
</html>`);
    win.document.close();
  }

  function exportSupportDetailedExcel(scope = 'filtered') {
    const { ctx, items } = buildScopeItems(scope);
    if (!items.length) {
      if (typeof toast === 'function') toast('Não há suportes para exportar neste filtro.', true);
      return;
    }
    const availableSectors = typeof spoolGetAvailableSectors === 'function' ? spoolGetAvailableSectors(items) : [];
    const summary = spoolBuildSupportSectorSummary(items, availableSectors);

    const sectorSheet = [['Setor', 'Total', 'Tipos', 'Instalados', 'Recebidos', 'Pendentes', 'Reprovados', 'Devolvidos', '% Instalado']];
    summary.sectors.forEach(sec => {
      const pct = sec.total ? Math.round((sec.installed / sec.total) * 100) : 0;
      sectorSheet.push([sec.name, sec.total, sec.types.length, sec.installed, sec.received, sec.pending, sec.rejected, sec.returned, `${pct}%`]);
    });
    const tot = summary.totals;
    sectorSheet.push(['TOTAL GERAL', tot.total, tot.distinctTypes, tot.installed, tot.received, tot.pending, tot.rejected, tot.returned, `${tot.total ? Math.round((tot.installed / tot.total) * 100) : 0}%`]);

    const typeSheet = [['Setor', 'Código (Tipo)', 'Classificação', 'Total', 'Instalado', 'Recebido', 'Pendente', 'Reprovado', 'Devolvido']];
    summary.sectors.forEach(sec => {
      sec.types.forEach(tp => {
        const cls = tp.fixed && tp.movable ? 'Fixo / Móvel' : (tp.movable ? 'Móvel' : 'Fixo');
        typeSheet.push([sec.name, tp.code, cls, tp.total, tp.installed, tp.received, tp.pending, tp.rejected, tp.returned]);
      });
    });

    const detailSheet = [['TAG', 'Código Base', 'DH', 'Setor', 'Ambiente / Subárea', 'Caderno / Prancha', 'Página', 'Diâmetro', 'Estrutura', 'Fixação', 'Status', 'Data']];
    items.forEach(it => {
      const secName = typeof spoolSectorDisplayName === 'function' ? spoolSectorDisplayName(it) : (it.sectorName || it.area || '');
      const base = typeof spoolSupportBaseCode === 'function' ? spoolSupportBaseCode(it.number) : it.number;
      const src = typeof spoolSupportSourceCode === 'function' ? spoolSupportSourceCode(it) : (it.cadernoCode || '');
      const dt = it.status === 'installed'
        ? fmtDateBr(it.installedDate || it.statusDate)
        : (it.status === 'received' ? fmtDateBr(it.receivedDate || it.statusDate) : '');
      detailSheet.push([
        it.number, base, normalizeDh(it.dh), secName, it.subArea || '',
        src, it.cadernoPage || '', it.diameter || '', it.structure || '', it.fixation || '',
        statusTextLabel(it.status), dt
      ]);
    });

    const dateSlug = new Date().toISOString().slice(0, 10);
    const dhSlug = ctx.activeDh === 'ALL' ? 'Todos_DHs' : normalizeDh(ctx.activeDh).replace(/\s+/g, '_');

    if (typeof XLSX !== 'undefined') {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sectorSheet), 'Resumo_Setores');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(typeSheet), 'Tipos_por_Setor');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detailSheet), 'Lista_Detalhada');
      XLSX.writeFile(wb, `Relatorio_Suportes_${dhSlug}_${dateSlug}.xlsx`);
      if (typeof toast === 'function') toast(`📥 Excel exportado com 3 abas (${items.length} suportes)!`);
    } else {
      const csv = detailSheet.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Relatorio_Suportes_${dhSlug}_${dateSlug}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      if (typeof toast === 'function') toast(`📥 CSV exportado (${items.length} suportes)!`);
    }
  }

  function copySupportWhatsAppReport(scope = 'filtered') {
    const { ctx, items } = buildScopeItems(scope);
    if (!items.length) {
      if (typeof toast === 'function') toast('Não há suportes neste filtro para copiar.', true);
      return;
    }
    const availableSectors = typeof spoolGetAvailableSectors === 'function' ? spoolGetAvailableSectors(items) : [];
    const summary = spoolBuildSupportSectorSummary(items, availableSectors);
    const t = summary.totals;
    const pctInst = t.total ? Math.round((t.installed / t.total) * 100) : 0;
    const hoje = new Date().toLocaleDateString('pt-BR');

    let txt = `🔩 *RELATÓRIO DE SUPORTES — OMNIA DC01*\n`;
    txt += `📅 *Data:* ${hoje} · *Recorte:* ${ctx.dhLabel} · ${ctx.sectorLabel}${ctx.statusFilter !== 'all' ? ` · ${ctx.statusLabel}` : ''}\n\n`;
    txt += `📊 *RESUMO GERAL (${t.total} suportes · ${t.distinctTypes} tipos):*\n`;
    txt += `🟢 *Instalados:* ${t.installed} (${pctInst}%)\n`;
    txt += `🟡 *Recebidos:* ${t.received}\n`;
    txt += `⚪ *Pendentes:* ${t.pending}\n`;
    if (t.rejected) txt += `🔴 *Reprovados:* ${t.rejected}\n`;
    if (t.returned) txt += `↩️ *Devolvidos:* ${t.returned}\n`;

    txt += `\n📍 *POR SETOR:*\n`;
    summary.sectors.forEach(sec => {
      const p = sec.total ? Math.round((sec.installed / sec.total) * 100) : 0;
      txt += `• *${sec.name}:* ${sec.total} total (🟢 ${sec.installed} inst · 🟡 ${sec.received} rec · ⚪ ${sec.pending} pend — ${p}%)\n`;
    });

    const topPending = summary.allTypes.filter(tp => tp.pending > 0).sort((a, b) => b.pending - a.pending).slice(0, 20);
    if (topPending.length) {
      txt += `\n⚪ *PRINCIPAIS TIPOS PENDENTES:*\n`;
      txt += topPending.map(tp => `${tp.code} (${tp.pending})`).join(' · ') + '\n';
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(() => {
        if (typeof toast === 'function') toast('📋 Resumo de suportes copiado para o WhatsApp!');
      }).catch(() => {
        prompt('Copie o texto abaixo:', txt);
      });
    } else {
      prompt('Copie o texto abaixo:', txt);
    }
  }

  window.spoolOpenSupportReportModal = openSupportReportModal;
  window.spoolOpenSupportReportPDF = openSupportReportPDF;
  window.spoolExportSupportDetailedExcel = exportSupportDetailedExcel;
  window.spoolCopySupportWhatsAppReport = copySupportWhatsAppReport;
})();

