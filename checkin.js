const CHECKIN_STORE_KEY = 'obraflow_daily_work_reports_v1';
const CHECKIN_TABLE = 'daily_work_reports';
const CHECKIN_STATUS = ['Concluído', 'Parcial', 'Não iniciado', 'Suspenso', 'Iniciado'];
const CHECKIN_EXTRA_LEGACY_STATUS = 'Extra (não programada)';
const CHECKIN_DISCIPLINES = ['Hidráulica', 'Isolamento', 'Duto', 'Logística'];
const CHECKIN_SHIFTS = ['Diurno', 'Noturno'];
const CHECKIN_WEATHER = ['Ensolarado', 'Nublado', 'Chuva leve', 'Chuva forte'];
const CHECKIN_UNITS = ['m', 'm²', 'un', 'kg', 'h'];
const CHECKIN_DATA_HALLS = Array.from({ length: 10 }, (_, index) => `DH ${String(index + 1).padStart(2, '0')}`);
const CHECKIN_TEST_ENGINEER = 'TESTE DO SISTEMA';
const CHECKIN_PROBLEMS = [
  ['01', 'Frente não liberada'],
  ['02', 'Falta de material'],
  ['03', 'Falta / revisão de projeto'],
  ['04', 'Interferência com outra disciplina'],
  ['05', 'Clima / chuva'],
  ['06', 'Falta de mão de obra'],
  ['07', 'Equipamento / ferramenta / PTA'],
  ['08', 'Segurança / paralisação'],
  ['OUTRO', 'Outro motivo']
];

let checkinReports = checkinLoadLocal();
let checkinLoadedRemote = false;
const checkinSubItemsCollapsed = new Map();
let checkinActiveTab = 'diario';
let checkinSelectedDate = checkinToday();
let checkinDisciplineFilter = '';
let checkinShiftFilter = '';
let checkinEngineerFilter = '';
let checkinDhFilter = '';
let checkinAreaFilter = '';
let checkinCompanyFilter = '';
let checkinPlanStart = checkinToday();
let checkinPlanEnd = checkinDateOffset(checkinToday(), 6);
let checkinPlanDisciplineFilter = '';
let checkinPlanShiftFilter = '';
let checkinPlanEngineerFilter = '';
let checkinPlanCompanyFilter = '';
let checkinPlanSearch = '';
let checkinCurveStart = checkinDateOffset(checkinToday(), -29);
let checkinCurveEnd = checkinToday();
let checkinCurveEngineer = '';
let checkinCurveDh = '';
let checkinCurveArea = '';
let checkinCurveLocationSearch = '';
let checkinCurveDiscipline = '';
let checkinCurveShift = '';
let checkinCurveCompany = '';
let checkinCurveWeekday = '';
let checkinCurveMetric = 'tasks';
let checkinPdfDailyChartWindow = 'week';
let checkinPdfHideSettledCarryover = false;
let checkinCurveDeviationOnly = false;
let checkinCurveBreakdownMode = 'task';
let checkinCurvePendingOnly = false;
let checkinSummaryStart = checkinWeekBounds(checkinToday()).start;
let checkinSummaryEnd = checkinWeekBounds(checkinToday()).end;
let checkinSummaryDh = '';
let checkinSummaryArea = '';
let checkinSummarySearch = '';
let checkinSummaryDiscipline = '';
let checkinSummaryEngineer = '';
let checkinSummaryCompany = '';
let checkinSummaryRepeatedOnly = false;
const CHECKIN_WEEKDAYS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

function checkinWeekBounds(dateStr) {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '').slice(0, 10))
    ? String(dateStr).slice(0, 10)
    : checkinToday();
  const date = new Date(`${base}T12:00:00`);
  const day = date.getDay(); // 0=Dom, 1=Seg ... 6=Sab
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const start = checkinDateOffset(base, diffToMonday);
  const end = checkinDateOffset(start, 6);
  return { start, end };
}

function checkinToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function checkinDateOffset(date, offset) {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + offset);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

function checkinFormatDate(value) {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('pt-BR').format(date);
}

function checkinFormatTime(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function checkinSlug(value) {
  return String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sem-nome';
}

function checkinReportId(date, dh, engineer) {
  return `daily-${date}-${checkinSlug(dh)}-${checkinSlug(engineer)}`;
}

function checkinIsTestReport(report) {
  if (!report) return false;
  const eng = String(report.engineer || '').trim().toUpperCase();
  if (eng === CHECKIN_TEST_ENGINEER || eng === 'TESTE DO SISTEMA') return true;
  if (String(report.id || '').includes('-teste-do-sistema')) return true;
  return Array.isArray(report.activities) && report.activities.length > 0
    && report.activities.every(a => String(a?.id || '').includes('-test-room-'));
}

function checkinLoadLocal() {
  try {
    const saved = JSON.parse(localStorage.getItem(CHECKIN_STORE_KEY) || '[]');
    if (!Array.isArray(saved)) return [];
    const migrated = saved.filter(r => !checkinIsTestReport(r)).map(checkinMigrateReportTaskTimes);
    return checkinReconcileCagReports(migrated).reports;
  } catch (error) {
    console.warn('Cópia local do check-in inválida:', error);
    return [];
  }
}

function checkinSaveLocal() {
  try { localStorage.setItem(CHECKIN_STORE_KEY, JSON.stringify(checkinReports)); }
  catch (error) { console.warn('Não foi possível salvar o check-in neste aparelho:', error); }
}

function checkinFromRow(row) {
  const data = row?.data && typeof row.data === 'object' ? row.data : {};
  return checkinMigrateReportTaskTimes({
    ...data,
    id: String(row?.id || data.id || ''),
    workDate: String(row?.work_date || data.workDate || ''),
    dh: String(row?.dh || data.dh || ''),
    engineer: String(row?.engineer_name || data.engineer || ''),
    updatedAt: row?.updated_at || data.updatedAt || new Date(0).toISOString(),
    activities: Array.isArray(data.activities) ? data.activities : []
  });
}

function checkinTimeInputValue(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function checkinIsoFromTimeInput(workDate, timeStr, fallbackIso = '') {
  const clean = String(timeStr || '').trim();
  if (!clean) return '';
  const match = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallbackIso;
  const dateBase = /^\d{4}-\d{2}-\d{2}$/.test(String(workDate || '').slice(0, 10))
    ? String(workDate).slice(0, 10)
    : checkinToday();
  const parsed = new Date(`${dateBase}T${match[1].padStart(2, '0')}:${match[2]}:00`);
  return Number.isNaN(parsed.getTime()) ? fallbackIso : parsed.toISOString();
}

function checkinResolveSectionDiscipline(text) {
  const norm = checkinNormalizeHeader(text);
  if (!norm || /interferencia/.test(norm)) return '';
  // Prioriza Duto quando o cabeçalho/seção for de dutos (mesmo que cite isolamento de duto)
  if (/\bdutos?\b|\bduct|\bdamper|\bventil/.test(norm) && !/^isolament/.test(norm)) return 'Duto';
  if (/^dutos?\b/.test(norm)) return 'Duto';
  if (/^isolament/.test(norm)) return 'Isolamento';
  if (/^hidraul|^tubul/.test(norm)) return 'Hidráulica';
  if (/^logist/.test(norm)) return 'Logística';
  if (/\bdutos?\b|\bduct|\bdamper|\bventil/.test(norm)) return 'Duto';
  if (/hidraul|hidrante|tubul|dreno|esgoto|agua|bomba|sprinkler/.test(norm)) return 'Hidráulica';
  if (/isolamento|isolante|armaflex|cladding|manta/.test(norm)) return 'Isolamento';
  if (/logistica|recebimento|movimentacao|transporte|descarga/.test(norm)) return 'Logística';
  return '';
}

function checkinIsGarbageActivity(activity) {
  if (!activity) return true;
  const pst = checkinNormalizeHeader(activity.pstItem);
  const sched = checkinNormalizeHeader(activity.scheduleId);
  const loc = checkinNormalizeHeader(activity.location);
  const act = checkinNormalizeHeader(activity.activity);
  const unit = checkinNormalizeHeader(activity.unit);

  // Cabeçalhos de tabela de atividades ou interferências ou metadados do bloco
  if (/^(?:item|item pst|n|no|num|numero)$/.test(pst) && /id cronograma|tipo codigo|descricao da interferencia/.test(`${sched} ${loc} ${act}`)) return true;
  if (/descricao da interferencia|tipo codigo|acao encaminhamento|responsavel causador/.test(`${loc} ${act}`)) return true;
  if (/^(?:empreiteira|empreiteira s|clima condicao da frente|efetivo hidraulica|efetivo dutos|efetivo isolamento|efetivo logistica|eng responsavel hc|supervisor|turno)$/.test(act)) return true;
  if (/^(?:efetivo hidraulica|efetivo dutos|efetivo isolamento|efetivo logistica|empreiteira s|clima condicao da frente)$/.test(pst)) return true;
  if (/inicio h|termino h|duracao h/.test(unit)) return true;
  return false;
}

function checkinIsExtraActivity(activity) {
  if (!activity) return false;
  return Boolean(
    activity.isExtra
    || activity.status === CHECKIN_EXTRA_LEGACY_STATUS
    || String(activity.id || '').includes('-extra-')
  );
}

function checkinIsCarryoverActivity(activity) {
  if (!activity) return false;
  return Boolean(
    activity.isCarryover
    || activity.carryoverSourceId
    || String(activity.id || '').includes('-carry-')
  );
}

function checkinNormalizeSearchText(value) {
  return checkinNormalizeHeader(value)
    .replace(/\bcag\s*0?(\d{1,2})\b/g, 'cag $1')
    .replace(/\bdh\s*0?(\d{1,2})\b/g, 'dh $1');
}

function checkinExtractAreaLabel(report, activity) {
  const loc = String(activity?.location || '').trim();
  const idStr = String(activity?.id || '');
  const cagLocMatch = loc.match(/\bCAG\s*0?(\d{1,2})\b/i);
  if (cagLocMatch) return `CAG ${Number(cagLocMatch[1])}`;
  const cagIdMatch = idStr.match(/-task-cag-0?(\d{1,2})-/i);
  if (cagIdMatch) return `CAG ${Number(cagIdMatch[1])}`;
  return String(report?.dh || '').trim() || 'Sem área';
}

function checkinExtractLocationLabel(report, activity) {
  const loc = String(activity?.location || '').trim();
  return loc || checkinExtractAreaLabel(report, activity);
}

function checkinDetectSubItemTemplate(activityText) {
  const text = String(activityText || '');
  const match = text.match(/\b(\d{1,2})\s*x?\s*(crah'?s?|maquinas?|máquinas?|equipamentos?|pecas?|peças?|chillers?|bombas?|fcu'?s?|fan\s*walls?|unidades?|salas?)\b/i);
  if (!match) return null;
  const count = Number(match[1]);
  if (count < 2 || count > 20) return null;
  const rawName = match[2].toUpperCase().replace(/'S$/i, '').replace(/S$/i, '');
  const labelMap = {
    'CRAH': 'CRAH',
    'MAQUINA': 'Máquina',
    'MÁQUINA': 'Máquina',
    'EQUIPAMENTO': 'Equip.',
    'PECA': 'Peça',
    'PEÇA': 'Peça',
    'CHILLER': 'Chiller',
    'BOMBA': 'Bomba',
    'FCU': 'FCU',
    'FAN WALL': 'Fan Wall',
    'UNIDADE': 'Unid.',
    'SALA': 'Sala'
  };
  return { count, prefix: labelMap[rawName] || rawName };
}

function checkinSubItemsSummary(subItems) {
  if (!Array.isArray(subItems) || !subItems.length) return null;
  const done = subItems.filter(item => item && item.done).length;
  const pendingLabels = subItems.filter(item => item && !item.done).map(item => item.label).filter(Boolean);
  return { total: subItems.length, done, pendingCount: subItems.length - done, pendingLabels };
}

function checkinAllAreas() {
  const areas = [];
  (Array.isArray(checkinReports) ? checkinReports : []).forEach(report => {
    if (report?.dh) areas.push(report.dh);
    (report?.activities || []).forEach(activity => {
      areas.push(checkinExtractAreaLabel(report, activity));
    });
  });
  return checkinUniqueOptions(areas).sort((a, b) => {
    const aCag = /^CAG\s+/i.test(a) ? 0 : 1;
    const bCag = /^CAG\s+/i.test(b) ? 0 : 1;
    if (aCag !== bCag) return aCag - bCag;
    return a.localeCompare(b, 'pt-BR', { numeric: true });
  });
}

function checkinActivityRecurrenceKey(dh, activity) {
  if (!activity) return '';
  const dhKey = checkinSlug(dh || '');
  const sid = String(activity.scheduleId || '').trim();
  const pst = String(activity.pstItem || '').trim();
  const loc = String(activity.location || '').trim();
  const act = String(activity.activity || '').trim();
  const cagMatch = loc.match(/\bCAG\s*0?(\d{1,2})\b/i);
  const areaKey = cagMatch ? `cag-${Number(cagMatch[1])}` : '';
  if (sid) {
    return `${dhKey}|${areaKey}|sid:${checkinSlug(sid)}`;
  }
  if (pst) {
    return `${dhKey}|${areaKey}|pst:${checkinSlug(pst)}|loc:${checkinSlug(loc)}|act:${checkinSlug(act)}`;
  }
  return `${dhKey}|${areaKey}|loc:${checkinSlug(loc)}|act:${checkinSlug(act)}`;
}

function checkinActivityOriginalPlannedMeters(activity) {
  if (!activity) return 0;
  if (checkinIsCarryoverActivity(activity)) return 0;
  const planned = checkinParseNumber(activity.plannedMeters);
  const carried = checkinParseNumber(activity.carryoverAddedMeters);
  if (carried > 0) {
    if (activity.basePlannedMeters !== undefined && activity.basePlannedMeters !== null) {
      return checkinParseNumber(activity.basePlannedMeters);
    }
    return Math.max(0, Math.round((planned - carried) * 100) / 100);
  }
  return planned;
}

function checkinBuildWeeklyRecurrenceIndex(anchorDate) {
  const { start, end } = checkinWeekBounds(anchorDate);
  const byKey = new Map();
  checkinReports
    .filter(r => r.workDate >= start && r.workDate <= end)
    .forEach(report => {
      (report.activities || []).forEach(activity => {
        const key = checkinActivityRecurrenceKey(report.dh, activity);
        if (!key) return;
        const entry = byKey.get(key) || {
          key,
          dates: new Set(),
          plannedTotal: 0,
          executedTotal: 0,
          unit: activity.unit || 'm',
          weekStart: start,
          weekEnd: end
        };
        entry.dates.add(report.workDate);
        entry.plannedTotal = Math.round((entry.plannedTotal + checkinActivityOriginalPlannedMeters(activity)) * 100) / 100;
        entry.executedTotal = Math.round((entry.executedTotal + checkinParseNumber(activity.executedMeters)) * 100) / 100;
        if (!entry.unit && activity.unit) entry.unit = activity.unit;
        byKey.set(key, entry);
      });
    });

  const result = new Map();
  byKey.forEach((entry, key) => {
    const remainingTotal = Math.max(0, Math.round((entry.plannedTotal - entry.executedTotal) * 100) / 100);
    const pct = entry.plannedTotal > 0
      ? Math.round((entry.executedTotal / entry.plannedTotal) * 100)
      : (entry.executedTotal > 0 ? 100 : 0);
    result.set(key, {
      daysCount: entry.dates.size,
      plannedTotal: entry.plannedTotal,
      executedTotal: entry.executedTotal,
      remainingTotal,
      unit: entry.unit || 'm',
      pct,
      weekStart: entry.weekStart,
      weekEnd: entry.weekEnd
    });
  });
  return result;
}

function checkinActivityRemainingMeters(activity) {
  if (!activity || activity.carryoverDismissed) return 0;
  const status = checkinResolveMigratedStatus(activity, activity.checkinAt, activity.checkoutAt);
  if (status === 'Concluído') return 0;
  const planned = checkinParseNumber(activity.plannedMeters);
  const executed = checkinParseNumber(activity.executedMeters);
  if (planned <= 0) return 0;
  const remaining = Math.round((planned - executed) * 100) / 100;
  return remaining > 0 ? remaining : 0;
}

function checkinShouldAutoCarryoverActivity(report, activity, { includeUnstartedPast = false } = {}) {
  const remaining = checkinActivityRemainingMeters(activity);
  if (remaining <= 0) return false;
  const executed = checkinParseNumber(activity.executedMeters);
  const status = checkinResolveMigratedStatus(activity, activity.checkinAt, activity.checkoutAt);
  if (executed > 0 || activity.checkoutAt || status === 'Parcial' || status === 'Suspenso') return true;
  if (includeUnstartedPast && report?.workDate && report.workDate < checkinToday()) return true;
  return false;
}

function checkinGetActivityCompany(report, activity, { onlyWhenStarted = false } = {}) {
  if (!activity) return '';
  const hasStarted = Boolean(activity.checkinAt || activity.checkoutAt || checkinParseNumber(activity.executedMeters) > 0);
  if (onlyWhenStarted && !hasStarted) return '';
  const own = String(activity.contractor || '').trim();
  if (own) return own;
  if (!hasStarted) return '';
  const reportCompanies = checkinUniqueContractors([report?.contractor]);
  return reportCompanies.length === 1 ? reportCompanies[0] : '';
}

function checkinCarryoverGroupKey(report, activity) {
  if (!activity) return '';
  const recKey = checkinActivityRecurrenceKey(report?.dh || '', activity);
  const discKey = checkinSlug(checkinGetActivityDiscipline(report, activity) || report?.discipline || '');
  return recKey ? `${recKey}|disc:${discKey}` : '';
}

function checkinConsolidateDuplicateCarryovers(report) {
  if (!report || !Array.isArray(report.activities) || report.activities.length <= 1) return 0;
  let removedCount = 0;

  // 1) Se há uma tarefa programada (não-carryover) e um carryover intocado da mesma tarefa+disciplina, consolida na programada
  const scheduledByKey = new Map();
  report.activities.forEach(item => {
    if (!checkinIsCarryoverActivity(item)) {
      const key = checkinCarryoverGroupKey(report, item);
      if (key && !scheduledByKey.has(key)) scheduledByKey.set(key, item);
    }
  });
  for (let idx = report.activities.length - 1; idx >= 0; idx -= 1) {
    const item = report.activities[idx];
    if (!checkinIsCarryoverActivity(item)) continue;
    const untouched = !item.checkinAt && !item.checkoutAt && !checkinParseNumber(item.executedMeters);
    if (!untouched) continue;
    const key = checkinCarryoverGroupKey(report, item);
    const target = key ? scheduledByKey.get(key) : null;
    if (target) {
      const added = checkinParseNumber(item.plannedMeters);
      if (added > 0) {
        const basePlanned = (target.basePlannedMeters !== undefined && target.basePlannedMeters !== null)
          ? checkinParseNumber(target.basePlannedMeters)
          : checkinParseNumber(target.plannedMeters);
        const existingAdded = checkinParseNumber(target.carryoverAddedMeters);
        const totalAdded = Math.round((existingAdded + added) * 100) / 100;
        const prevIds = Array.isArray(target.carryoverSourceIds)
          ? target.carryoverSourceIds
          : (target.carryoverMergedFromId ? [target.carryoverMergedFromId] : []);
        const itemIds = Array.isArray(item.carryoverSourceIds)
          ? item.carryoverSourceIds
          : (item.carryoverSourceId ? [item.carryoverSourceId] : [item.id]);
        target.basePlannedMeters = basePlanned;
        target.carryoverAddedMeters = totalAdded;
        target.carryoverMergedFromId = target.carryoverMergedFromId || itemIds[0] || item.id;
        target.carryoverSourceIds = [...new Set([...prevIds, ...itemIds].filter(Boolean))];
        target.carryoverFromDate = target.carryoverFromDate || item.carryoverFromDate || '';
        target.carryoverOriginDate = target.carryoverOriginDate || item.carryoverOriginDate || item.carryoverFromDate || '';
        target.plannedMeters = Math.round((basePlanned + totalAdded) * 100) / 100;
      }
      report.activities.splice(idx, 1);
      removedCount += 1;
    }
  }

  // 2) Se há múltiplas linhas de carryover da mesma tarefa+disciplina, consolida em uma única linha somando a metragem
  const carryByKey = new Map();
  for (let idx = 0; idx < report.activities.length; idx += 1) {
    const item = report.activities[idx];
    if (!checkinIsCarryoverActivity(item)) continue;
    const key = checkinCarryoverGroupKey(report, item);
    if (!key) continue;
    const primary = carryByKey.get(key);
    if (!primary) {
      carryByKey.set(key, item);
      continue;
    }
    const untouched = !item.checkinAt && !item.checkoutAt && !checkinParseNumber(item.executedMeters);
    if (!untouched) continue;
    primary.plannedMeters = Math.round((checkinParseNumber(primary.plannedMeters) + checkinParseNumber(item.plannedMeters)) * 100) / 100;
    primary.carryoverOriginalPlanned = Math.round((checkinParseNumber(primary.carryoverOriginalPlanned || primary.plannedMeters) + checkinParseNumber(item.carryoverOriginalPlanned || item.plannedMeters)) * 100) / 100;
    const primaryIds = Array.isArray(primary.carryoverSourceIds)
      ? primary.carryoverSourceIds
      : (primary.carryoverSourceId ? [primary.carryoverSourceId] : []);
    const dupIds = Array.isArray(item.carryoverSourceIds)
      ? item.carryoverSourceIds
      : (item.carryoverSourceId ? [item.carryoverSourceId] : []);
    primary.carryoverSourceIds = [...new Set([...primaryIds, ...dupIds].filter(Boolean))];
    if (!primary.carryoverSourceId && primary.carryoverSourceIds.length) {
      primary.carryoverSourceId = primary.carryoverSourceIds[0];
    }
    report.activities.splice(idx, 1);
    idx -= 1;
    removedCount += 1;
  }

  return removedCount;
}

function checkinSyncCarryoverForReport(sourceReport, { includeUnstartedPast = false } = {}) {
  if (!sourceReport || !sourceReport.workDate || !sourceReport.dh || !sourceReport.engineer) return null;
  const nextDate = checkinDateOffset(sourceReport.workDate, 1);
  if (!nextDate) return null;
  const nextReportId = checkinReportId(nextDate, sourceReport.dh, sourceReport.engineer);
  const existingNextReport = checkinGetReport(nextReportId);
  let nextReport = existingNextReport ? structuredClone(existingNextReport) : null;
  let changed = false;
  let addedCount = 0;
  let updatedCount = 0;
  let removedCount = 0;

  // Índice semanal para não puxar saldo de tarefas que já atingiram 100% na semana
  const weeklyRecurrence = checkinBuildWeeklyRecurrenceIndex(sourceReport.workDate);

  // Agrupa atividades da mesma tarefa+disciplina no dia de origem para nunca gerar carryovers duplicados
  const groupedSources = new Map();
  (sourceReport.activities || []).forEach(activity => {
    if (!activity || !activity.id) return;
    const groupKey = checkinCarryoverGroupKey(sourceReport, activity) || `id:${activity.id}`;
    const recKey = checkinActivityRecurrenceKey(sourceReport.dh, activity);
    const weeklyInfo = recKey ? weeklyRecurrence.get(recKey) : null;
    const alreadyDoneForWeek = Boolean(weeklyInfo && weeklyInfo.plannedTotal > 0 && weeklyInfo.executedTotal >= weeklyInfo.plannedTotal);
    const remaining = alreadyDoneForWeek ? 0 : checkinActivityRemainingMeters(activity);
    const shouldCarry = !alreadyDoneForWeek && checkinShouldAutoCarryoverActivity(sourceReport, activity, { includeUnstartedPast });
    const entry = groupedSources.get(groupKey) || {
      groupKey,
      representative: activity,
      sourceIds: [],
      totalRemaining: 0,
      totalOriginalPlanned: 0,
      hasCarryable: false
    };
    entry.sourceIds.push(activity.id);
    if (shouldCarry && remaining > 0) {
      entry.totalRemaining = Math.round((entry.totalRemaining + remaining) * 100) / 100;
      entry.totalOriginalPlanned = Math.round((entry.totalOriginalPlanned + checkinParseNumber(activity.carryoverOriginalPlanned || activity.plannedMeters)) * 100) / 100;
      entry.hasCarryable = true;
      if (!entry.representative || checkinIsCarryoverActivity(entry.representative)) {
        entry.representative = activity;
      }
    }
    groupedSources.set(groupKey, entry);
  });

  groupedSources.forEach(group => {
    const activity = group.representative;
    const remaining = group.totalRemaining;
    const shouldCarry = group.hasCarryable && remaining > 0;
    const sourceIdSet = new Set(group.sourceIds);
    const primarySourceId = group.sourceIds[0];

    const matchingCarryIndices = nextReport
      ? (nextReport.activities || []).reduce((acc, item, idx) => {
        if (!checkinIsCarryoverActivity(item)) return acc;
        const itemGroupKey = checkinCarryoverGroupKey(nextReport, item);
        const itemSrcIds = Array.isArray(item.carryoverSourceIds) ? item.carryoverSourceIds : [];
        if (
          sourceIdSet.has(item.carryoverSourceId)
          || itemSrcIds.some(id => sourceIdSet.has(id))
          || (group.groupKey && itemGroupKey === group.groupKey)
        ) {
          acc.push(idx);
        }
        return acc;
      }, [])
      : [];
    const carryIdx = matchingCarryIndices.length ? matchingCarryIndices[0] : -1;

    const mergedTargetIdx = nextReport
      ? (nextReport.activities || []).findIndex(item =>
        !checkinIsCarryoverActivity(item)
        && (sourceIdSet.has(item.carryoverMergedFromId)
          || (Array.isArray(item.carryoverSourceIds) && item.carryoverSourceIds.some(id => sourceIdSet.has(id)))
          || (group.groupKey && checkinCarryoverGroupKey(nextReport, item) === group.groupKey))
      )
      : -1;

    if (shouldCarry) {
      if (mergedTargetIdx >= 0 && nextReport) {
        // A atividade já está programada no dia seguinte: consolida o saldo em uma única linha!
        const target = nextReport.activities[mergedTargetIdx];
        const basePlanned = (target.basePlannedMeters !== undefined && target.basePlannedMeters !== null)
          ? checkinParseNumber(target.basePlannedMeters)
          : checkinParseNumber(target.plannedMeters);
        const newPlanned = Math.round((basePlanned + remaining) * 100) / 100;
        if (
          target.carryoverMergedFromId !== primarySourceId
          || checkinParseNumber(target.carryoverAddedMeters) !== remaining
          || checkinParseNumber(target.plannedMeters) !== newPlanned
        ) {
          target.basePlannedMeters = basePlanned;
          target.carryoverAddedMeters = remaining;
          target.carryoverMergedFromId = primarySourceId;
          target.carryoverSourceIds = [...group.sourceIds];
          target.carryoverFromDate = sourceReport.workDate;
          target.carryoverOriginDate = activity.carryoverOriginDate || sourceReport.workDate;
          target.plannedMeters = newPlanned;
          changed = true;
          updatedCount += 1;
        }
        // Remove qualquer linha duplicada de carryover antigo sem apontamento
        for (let i = matchingCarryIndices.length - 1; i >= 0; i -= 1) {
          const dupIdx = matchingCarryIndices[i];
          if (dupIdx === mergedTargetIdx) continue;
          const dupCarry = nextReport.activities[dupIdx];
          const untouched = dupCarry && !dupCarry.checkinAt && !dupCarry.checkoutAt && !checkinParseNumber(dupCarry.executedMeters);
          if (untouched) {
            nextReport.activities.splice(dupIdx, 1);
            changed = true;
            removedCount += 1;
          }
        }
      } else {
        if (!nextReport) {
          nextReport = checkinCreateReport({
            workDate: nextDate,
            dh: sourceReport.dh,
            engineer: sourceReport.engineer,
            discipline: checkinGetActivityDiscipline(sourceReport, activity) || sourceReport.discipline || '',
            stage: sourceReport.stage || '',
            front: sourceReport.front || '',
            contractor: activity.contractor || sourceReport.contractor || '',
            hcEngineer: sourceReport.hcEngineer || sourceReport.engineer || '',
            supervisor: sourceReport.supervisor || '',
            shift: checkinGetActivityShift(sourceReport, activity) || sourceReport.shift || ''
          });
        }
        if (carryIdx < 0) {
          const carryId = `${nextReport.id}-carry-${checkinSlug(primarySourceId)}`;
          nextReport.activities.push({
            id: carryId,
            pstItem: activity.pstItem || '',
            scheduleId: activity.scheduleId || '',
            discipline: checkinGetActivityDiscipline(sourceReport, activity) || sourceReport.discipline || '',
            shift: checkinGetActivityShift(sourceReport, activity),
            contractor: activity.contractor || '',
            actualCrew: null,
            ptaCount: null,
            forkliftCount: null,
            location: activity.location || '',
            activity: activity.activity || '',
            unit: activity.unit || 'm',
            plannedMeters: remaining,
            executedMeters: 0,
            status: 'Não iniciado',
            problemCode: '',
            problemOther: '',
            notes: '',
            checkinAt: '',
            checkoutAt: '',
            ...(checkinIsExtraActivity(activity) ? { isExtra: true } : {}),
            isCarryover: true,
            carryoverFromDate: sourceReport.workDate,
            carryoverOriginDate: activity.carryoverOriginDate || sourceReport.workDate,
            carryoverSourceId: primarySourceId,
            carryoverSourceIds: [...group.sourceIds],
            carryoverOriginalPlanned: group.totalOriginalPlanned || checkinParseNumber(activity.carryoverOriginalPlanned || activity.plannedMeters)
          });
          changed = true;
          addedCount += 1;
        } else {
          const existingCarry = nextReport.activities[carryIdx];
          const untouched = !existingCarry.checkinAt && !existingCarry.checkoutAt && !checkinParseNumber(existingCarry.executedMeters);
          if (untouched && (checkinParseNumber(existingCarry.plannedMeters) !== remaining || existingCarry.carryoverSourceId !== primarySourceId)) {
            existingCarry.plannedMeters = remaining;
            existingCarry.carryoverSourceId = primarySourceId;
            existingCarry.carryoverSourceIds = [...group.sourceIds];
            existingCarry.carryoverOriginalPlanned = group.totalOriginalPlanned || existingCarry.carryoverOriginalPlanned;
            existingCarry.unit = activity.unit || existingCarry.unit || 'm';
            changed = true;
            updatedCount += 1;
          }
          // Remove eventuais duplicatas extras de carryover da mesma tarefa
          for (let i = matchingCarryIndices.length - 1; i >= 1; i -= 1) {
            const dupIdx = matchingCarryIndices[i];
            const dupCarry = nextReport.activities[dupIdx];
            const dupUntouched = dupCarry && !dupCarry.checkinAt && !dupCarry.checkoutAt && !checkinParseNumber(dupCarry.executedMeters);
            if (dupUntouched) {
              nextReport.activities.splice(dupIdx, 1);
              changed = true;
              removedCount += 1;
            }
          }
        }
      }
    } else if (nextReport) {
      // Sem saldo pendente: reverte saldo consolidado ou remove linhas de carryover se ainda não apontadas
      if (mergedTargetIdx >= 0) {
        const target = nextReport.activities[mergedTargetIdx];
        if ((sourceIdSet.has(target.carryoverMergedFromId) || (Array.isArray(target.carryoverSourceIds) && target.carryoverSourceIds.some(id => sourceIdSet.has(id)))) && checkinParseNumber(target.carryoverAddedMeters) > 0) {
          const basePlanned = (target.basePlannedMeters !== undefined && target.basePlannedMeters !== null)
            ? checkinParseNumber(target.basePlannedMeters)
            : Math.max(0, Math.round((checkinParseNumber(target.plannedMeters) - checkinParseNumber(target.carryoverAddedMeters)) * 100) / 100);
          target.plannedMeters = basePlanned;
          delete target.basePlannedMeters;
          delete target.carryoverAddedMeters;
          delete target.carryoverMergedFromId;
          delete target.carryoverSourceIds;
          delete target.carryoverFromDate;
          delete target.carryoverOriginDate;
          changed = true;
          removedCount += 1;
        }
      }
      for (let i = matchingCarryIndices.length - 1; i >= 0; i -= 1) {
        const dupIdx = matchingCarryIndices[i];
        const existingCarry = nextReport.activities[dupIdx];
        const untouched = existingCarry && !existingCarry.checkinAt && !existingCarry.checkoutAt && !checkinParseNumber(existingCarry.executedMeters);
        if (untouched) {
          nextReport.activities.splice(dupIdx, 1);
          changed = true;
          removedCount += 1;
        }
      }
    }
  });

  // Limpeza adicional: consolida qualquer linha antiga de carryover duplicada no mesmo diário
  if (nextReport) {
    const dedupRemoved = checkinConsolidateDuplicateCarryovers(nextReport);
    if (dedupRemoved > 0) {
      changed = true;
      removedCount += dedupRemoved;
    }
  }

  if (!changed || !nextReport) return null;
  if (!nextReport.activities.length) {
    return {
      nextReport: null,
      deletedReportId: nextReport.id,
      nextDate,
      addedCount,
      updatedCount,
      removedCount
    };
  }
  const checkedIn = nextReport.activities.filter(item => item.checkinAt);
  const checkedOut = nextReport.activities.filter(item => item.checkoutAt);
  nextReport.checkinAt = checkedIn.map(item => item.checkinAt).sort()[0] || '';
  nextReport.checkoutAt = nextReport.activities.length && checkedOut.length === nextReport.activities.length
    ? checkedOut.map(item => item.checkoutAt).sort().at(-1) : '';
  nextReport.status = nextReport.checkoutAt ? 'fechado' : nextReport.checkinAt ? 'iniciado' : 'planejado';
  nextReport.contractor = checkinUniqueContractors([
    ...nextReport.activities.map(a => a.contractor),
    nextReport.contractor
  ]).join(', ');
  return { nextReport, deletedReportId: '', nextDate, addedCount, updatedCount, removedCount };
}

async function checkinDeleteReportById(reportId) {
  if (!reportId) return false;
  checkinReports = checkinReports.filter(item => item.id !== reportId);
  checkinSaveLocal();
  if (typeof supabaseRestRequest === 'function' && navigator.onLine !== false) {
    try {
      await supabaseRestRequest(`${CHECKIN_TABLE}?id=eq.${encodeURIComponent(reportId)}`, {
        method: 'DELETE',
        queueOffline: false
      });
    } catch (error) {
      console.warn('Não foi possível remover diário vazio no banco:', error);
    }
  }
  return true;
}

async function checkinPersistWithCarryover(report, carryResult, { silent = true } = {}) {
  const toPersist = carryResult?.nextReport ? [report, carryResult.nextReport] : report;
  const saved = await checkinPersistReports(toPersist, { silent });
  if (carryResult?.deletedReportId) {
    await checkinDeleteReportById(carryResult.deletedReportId);
  }
  return saved;
}

function checkinCarryoverLookbackStart(targetDate) {
  const { start: weekStart } = checkinWeekBounds(targetDate);
  return checkinDateOffset(weekStart, -7);
}

function checkinMarkCarryoverDismissedInSources(report, activity) {
  if (!report || !activity) return [];
  const isStandaloneCarry = checkinIsCarryoverActivity(activity);
  const sourceId = isStandaloneCarry ? activity.carryoverSourceId : activity.carryoverMergedFromId;
  const sourceIds = new Set([
    ...(Array.isArray(activity.carryoverSourceIds) ? activity.carryoverSourceIds : []),
    ...(sourceId ? [sourceId] : [])
  ].filter(Boolean));
  const targetGroupKey = checkinCarryoverGroupKey(report, activity);
  const targetRecKey = checkinActivityRecurrenceKey(report.dh, activity);

  const updatedReports = [];
  checkinReports
    .filter(src =>
      src.dh === report.dh
      && src.workDate < report.workDate
    )
    .forEach(srcReport => {
      const clonedSrc = structuredClone(srcReport);
      let anyDismissed = false;
      (clonedSrc.activities || []).forEach(item => {
        const matchesId = sourceIds.has(item.id);
        const matchesGroup = Boolean(targetGroupKey && checkinCarryoverGroupKey(clonedSrc, item) === targetGroupKey);
        const matchesRec = Boolean(targetRecKey && checkinActivityRecurrenceKey(clonedSrc.dh, item) === targetRecKey);
        if (matchesId || matchesGroup || matchesRec) {
          if (!item.carryoverDismissed) {
            item.carryoverDismissed = true;
            anyDismissed = true;
          }
        }
      });
      if (anyDismissed) {
        updatedReports.push(clonedSrc);
      }
    });
  return updatedReports;
}

async function checkinSyncCarryoverFromPreviousDay(targetDate, { persist = true, forceIncludeUnstarted = false } = {}) {
  if (!targetDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(targetDate))) {
    return { totalAdded: 0, totalUpdated: 0, totalRemoved: 0, changedReports: [], deletedReportIds: [] };
  }
  const prevDate = checkinDateOffset(targetDate, -1);
  const lookbackStart = checkinCarryoverLookbackStart(targetDate);
  const { start: targetWeekStart } = checkinWeekBounds(targetDate);
  const today = checkinToday();
  const weeklyRecurrence = checkinBuildWeeklyRecurrenceIndex(targetDate);

  // Agrupa todos os diários anteriores na janela [lookbackStart, targetDate) por (dh + engineer)
  const priorReports = checkinReports
    .filter(report => report.workDate >= lookbackStart && report.workDate < targetDate && report.dh && report.engineer)
    .sort((a, b) => a.workDate.localeCompare(b.workDate));

  const scopesByKey = new Map();
  priorReports.forEach(report => {
    const scopeKey = `${checkinSlug(report.dh)}|${checkinSlug(report.engineer)}`;
    let scope = scopesByKey.get(scopeKey);
    if (!scope) {
      scope = { dh: report.dh, engineer: report.engineer, latestReport: report, groups: new Map() };
      scopesByKey.set(scopeKey, scope);
    }
    scope.latestReport = report;
    (report.activities || []).forEach(activity => {
      if (!activity || !activity.id) return;
      const groupKey = checkinCarryoverGroupKey(report, activity) || `id:${activity.id}`;
      let group = scope.groups.get(groupKey);
      if (!group) {
        group = { groupKey, byDate: new Map() };
        scope.groups.set(groupKey, group);
      }
      const list = group.byDate.get(report.workDate) || [];
      list.push(activity);
      group.byDate.set(report.workDate, list);
    });
  });

  const changedReports = [];
  const deletedReportIds = [];
  let totalAdded = 0;
  let totalUpdated = 0;
  let totalRemoved = 0;

  scopesByKey.forEach(scope => {
    const targetReportId = checkinReportId(targetDate, scope.dh, scope.engineer);
    const existingTargetReport = checkinGetReport(targetReportId);
    let targetReport = existingTargetReport ? structuredClone(existingTargetReport) : null;
    let changed = false;
    let addedCount = 0;
    let updatedCount = 0;
    let removedCount = 0;

    scope.groups.forEach(group => {
      const sortedDates = [...group.byDate.keys()].sort();
      let runningBalance = 0;
      let prevWeekStart = '';
      let originDate = '';
      let lastSourceDate = '';
      let totalOriginalPlanned = 0;
      let hasEligibleSource = false;
      let representative = null;
      const sourceIds = [];
      const sourceDates = [];

      sortedDates.forEach(workDate => {
        const dayWeekStart = checkinWeekBounds(workDate).start;
        if (prevWeekStart && dayWeekStart !== prevWeekStart && runningBalance < 0) {
          runningBalance = 0;
        }
        prevWeekStart = dayWeekStart;

        const items = group.byDate.get(workDate) || [];
        if (!items.length) return;

        const activeItems = items.filter(a => !a.carryoverDismissed);
        if (!activeItems.length) {
          runningBalance = 0;
          originDate = '';
          lastSourceDate = '';
          totalOriginalPlanned = 0;
          hasEligibleSource = false;
          sourceIds.length = 0;
          sourceDates.length = 0;
          return;
        }

        const dayBasePlanned = activeItems.reduce((sum, a) => sum + checkinActivityOriginalPlannedMeters(a), 0);
        const dayExecuted = activeItems.reduce((sum, a) => sum + checkinParseNumber(a.executedMeters), 0);
        const allConcluded = activeItems.every(a => checkinResolveMigratedStatus(a, a.checkinAt, a.checkoutAt) === 'Concluído');
        const hasProgressOrCheckout = activeItems.some(a => {
          const st = checkinResolveMigratedStatus(a, a.checkinAt, a.checkoutAt);
          return checkinParseNumber(a.executedMeters) > 0 || Boolean(a.checkoutAt) || st === 'Parcial' || st === 'Suspenso';
        });
        const includeUnstarted = forceIncludeUnstarted || workDate < today;

        if (allConcluded) {
          runningBalance = 0;
        } else if (includeUnstarted || hasProgressOrCheckout) {
          runningBalance = Math.round((runningBalance + dayBasePlanned - dayExecuted) * 100) / 100;
          if (dayBasePlanned > 0 || hasProgressOrCheckout || runningBalance > 0) {
            hasEligibleSource = true;
          }
        } else if (dayExecuted > 0) {
          runningBalance = Math.round((runningBalance - dayExecuted) * 100) / 100;
        }

        if (dayBasePlanned > 0) {
          if (!originDate) originDate = workDate;
          lastSourceDate = workDate;
          totalOriginalPlanned = Math.round((totalOriginalPlanned + dayBasePlanned) * 100) / 100;
        } else if (dayExecuted > 0) {
          lastSourceDate = workDate;
        }

        if (!sourceDates.includes(workDate)) sourceDates.push(workDate);
        activeItems.forEach(a => {
          if (a.id) sourceIds.push(a.id);
          if (!representative || checkinIsCarryoverActivity(representative)) {
            representative = a;
          }
        });

        if (runningBalance <= 0) {
          originDate = '';
        }
      });

      const activity = representative;
      const recKey = activity ? checkinActivityRecurrenceKey(scope.dh, activity) : '';
      const weeklyInfo = recKey ? weeklyRecurrence.get(recKey) : null;
      const isPurelyCurrentWeek = Boolean(originDate && originDate >= targetWeekStart);
      const alreadyDoneForWeek = Boolean(
        isPurelyCurrentWeek
        && weeklyInfo
        && weeklyInfo.plannedTotal > 0
        && weeklyInfo.executedTotal >= weeklyInfo.plannedTotal
      );
      const remaining = alreadyDoneForWeek ? 0 : Math.max(0, Math.round(runningBalance * 100) / 100);
      const shouldCarry = Boolean(activity && !alreadyDoneForWeek && hasEligibleSource && remaining > 0);

      const allGroupSourceIds = new Set(sourceIds);
      group.byDate.forEach(items => items.forEach(a => { if (a?.id) allGroupSourceIds.add(a.id); }));
      const primarySourceId = sourceIds[sourceIds.length - 1] || [...allGroupSourceIds][0] || '';
      const effectiveFromDate = lastSourceDate || sourceDates[sourceDates.length - 1] || prevDate;
      const effectiveOriginDate = originDate || effectiveFromDate;

      const matchingCarryIndices = targetReport
        ? (targetReport.activities || []).reduce((acc, item, idx) => {
          if (!checkinIsCarryoverActivity(item)) return acc;
          const itemGroupKey = checkinCarryoverGroupKey(targetReport, item);
          const itemSrcIds = Array.isArray(item.carryoverSourceIds) ? item.carryoverSourceIds : [];
          if (
            allGroupSourceIds.has(item.carryoverSourceId)
            || itemSrcIds.some(id => allGroupSourceIds.has(id))
            || (group.groupKey && itemGroupKey === group.groupKey)
          ) {
            acc.push(idx);
          }
          return acc;
        }, [])
        : [];
      const carryIdx = matchingCarryIndices.length ? matchingCarryIndices[0] : -1;

      const mergedTargetIdx = targetReport
        ? (targetReport.activities || []).findIndex(item =>
          !checkinIsCarryoverActivity(item)
          && (allGroupSourceIds.has(item.carryoverMergedFromId)
            || (Array.isArray(item.carryoverSourceIds) && item.carryoverSourceIds.some(id => allGroupSourceIds.has(id)))
            || (group.groupKey && checkinCarryoverGroupKey(targetReport, item) === group.groupKey))
        )
        : -1;

      if (shouldCarry) {
        if (mergedTargetIdx >= 0 && targetReport) {
          const target = targetReport.activities[mergedTargetIdx];
          const basePlanned = (target.basePlannedMeters !== undefined && target.basePlannedMeters !== null)
            ? checkinParseNumber(target.basePlannedMeters)
            : checkinParseNumber(target.plannedMeters);
          const newPlanned = Math.round((basePlanned + remaining) * 100) / 100;
          if (
            target.carryoverMergedFromId !== primarySourceId
            || checkinParseNumber(target.carryoverAddedMeters) !== remaining
            || checkinParseNumber(target.plannedMeters) !== newPlanned
            || target.carryoverFromDate !== effectiveFromDate
            || target.carryoverOriginDate !== effectiveOriginDate
          ) {
            target.basePlannedMeters = basePlanned;
            target.carryoverAddedMeters = remaining;
            target.carryoverMergedFromId = primarySourceId;
            target.carryoverSourceIds = [...new Set(sourceIds)];
            target.carryoverSourceDates = [...sourceDates];
            target.carryoverFromDate = effectiveFromDate;
            target.carryoverOriginDate = effectiveOriginDate;
            target.plannedMeters = newPlanned;
            changed = true;
            updatedCount += 1;
          }
          for (let i = matchingCarryIndices.length - 1; i >= 0; i -= 1) {
            const dupIdx = matchingCarryIndices[i];
            if (dupIdx === mergedTargetIdx) continue;
            const dupCarry = targetReport.activities[dupIdx];
            const untouched = dupCarry && !dupCarry.checkinAt && !dupCarry.checkoutAt && !checkinParseNumber(dupCarry.executedMeters);
            if (untouched) {
              targetReport.activities.splice(dupIdx, 1);
              changed = true;
              removedCount += 1;
            }
          }
        } else {
          const srcMeta = scope.latestReport;
          if (!targetReport) {
            targetReport = checkinCreateReport({
              workDate: targetDate,
              dh: scope.dh,
              engineer: scope.engineer,
              discipline: checkinGetActivityDiscipline(srcMeta, activity) || srcMeta.discipline || '',
              stage: srcMeta.stage || '',
              front: srcMeta.front || '',
              contractor: activity.contractor || srcMeta.contractor || '',
              hcEngineer: srcMeta.hcEngineer || scope.engineer || '',
              supervisor: srcMeta.supervisor || '',
              shift: checkinGetActivityShift(srcMeta, activity) || srcMeta.shift || ''
            });
          }
          if (carryIdx < 0) {
            const carryId = `${targetReport.id}-carry-${checkinSlug(primarySourceId)}`;
            targetReport.activities.push({
              id: carryId,
              pstItem: activity.pstItem || '',
              scheduleId: activity.scheduleId || '',
              discipline: checkinGetActivityDiscipline(srcMeta, activity) || srcMeta.discipline || '',
              shift: checkinGetActivityShift(srcMeta, activity),
              contractor: activity.contractor || '',
              actualCrew: null,
              ptaCount: null,
              forkliftCount: null,
              location: activity.location || '',
              activity: activity.activity || '',
              unit: activity.unit || 'm',
              plannedMeters: remaining,
              executedMeters: 0,
              status: 'Não iniciado',
              problemCode: '',
              problemOther: '',
              notes: '',
              checkinAt: '',
              checkoutAt: '',
              ...(checkinIsExtraActivity(activity) ? { isExtra: true } : {}),
              isCarryover: true,
              carryoverFromDate: effectiveFromDate,
              carryoverOriginDate: effectiveOriginDate,
              carryoverSourceId: primarySourceId,
              carryoverSourceIds: [...new Set(sourceIds)],
              carryoverSourceDates: [...sourceDates],
              carryoverOriginalPlanned: totalOriginalPlanned || checkinParseNumber(activity.carryoverOriginalPlanned || activity.plannedMeters)
            });
            changed = true;
            addedCount += 1;
          } else {
            const existingCarry = targetReport.activities[carryIdx];
            const untouched = !existingCarry.checkinAt && !existingCarry.checkoutAt && !checkinParseNumber(existingCarry.executedMeters);
            if (
              untouched
              && (checkinParseNumber(existingCarry.plannedMeters) !== remaining
                || existingCarry.carryoverSourceId !== primarySourceId
                || existingCarry.carryoverFromDate !== effectiveFromDate
                || existingCarry.carryoverOriginDate !== effectiveOriginDate)
            ) {
              existingCarry.plannedMeters = remaining;
              existingCarry.carryoverSourceId = primarySourceId;
              existingCarry.carryoverSourceIds = [...new Set(sourceIds)];
              existingCarry.carryoverSourceDates = [...sourceDates];
              existingCarry.carryoverFromDate = effectiveFromDate;
              existingCarry.carryoverOriginDate = effectiveOriginDate;
              existingCarry.carryoverOriginalPlanned = totalOriginalPlanned || existingCarry.carryoverOriginalPlanned;
              existingCarry.unit = activity.unit || existingCarry.unit || 'm';
              changed = true;
              updatedCount += 1;
            }
            for (let i = matchingCarryIndices.length - 1; i >= 1; i -= 1) {
              const dupIdx = matchingCarryIndices[i];
              const dupCarry = targetReport.activities[dupIdx];
              const dupUntouched = dupCarry && !dupCarry.checkinAt && !dupCarry.checkoutAt && !checkinParseNumber(dupCarry.executedMeters);
              if (dupUntouched) {
                targetReport.activities.splice(dupIdx, 1);
                changed = true;
                removedCount += 1;
              }
            }
          }
        }
      } else if (targetReport) {
        if (mergedTargetIdx >= 0) {
          const target = targetReport.activities[mergedTargetIdx];
          if (
            (allGroupSourceIds.has(target.carryoverMergedFromId)
              || (Array.isArray(target.carryoverSourceIds) && target.carryoverSourceIds.some(id => allGroupSourceIds.has(id)))
              || (group.groupKey && checkinCarryoverGroupKey(targetReport, target) === group.groupKey))
            && checkinParseNumber(target.carryoverAddedMeters) > 0
          ) {
            const basePlanned = (target.basePlannedMeters !== undefined && target.basePlannedMeters !== null)
              ? checkinParseNumber(target.basePlannedMeters)
              : Math.max(0, Math.round((checkinParseNumber(target.plannedMeters) - checkinParseNumber(target.carryoverAddedMeters)) * 100) / 100);
            target.plannedMeters = basePlanned;
            delete target.basePlannedMeters;
            delete target.carryoverAddedMeters;
            delete target.carryoverMergedFromId;
            delete target.carryoverSourceIds;
            delete target.carryoverSourceDates;
            delete target.carryoverFromDate;
            delete target.carryoverOriginDate;
            changed = true;
            removedCount += 1;
          }
        }
        for (let i = matchingCarryIndices.length - 1; i >= 0; i -= 1) {
          const dupIdx = matchingCarryIndices[i];
          const existingCarry = targetReport.activities[dupIdx];
          const untouched = existingCarry && !existingCarry.checkinAt && !existingCarry.checkoutAt && !checkinParseNumber(existingCarry.executedMeters);
          if (untouched) {
            targetReport.activities.splice(dupIdx, 1);
            changed = true;
            removedCount += 1;
          }
        }
      }
    });

    if (targetReport) {
      const dedupRemoved = checkinConsolidateDuplicateCarryovers(targetReport);
      if (dedupRemoved > 0) {
        changed = true;
        removedCount += dedupRemoved;
      }
    }

    if (!changed || !targetReport) return;

    if (!targetReport.activities.length) {
      deletedReportIds.push(targetReport.id);
      totalRemoved += removedCount;
      return;
    }

    const checkedIn = targetReport.activities.filter(item => item.checkinAt);
    const checkedOut = targetReport.activities.filter(item => item.checkoutAt);
    targetReport.checkinAt = checkedIn.map(item => item.checkinAt).sort()[0] || '';
    targetReport.checkoutAt = targetReport.activities.length && checkedOut.length === targetReport.activities.length
      ? checkedOut.map(item => item.checkoutAt).sort().at(-1) : '';
    targetReport.status = targetReport.checkoutAt ? 'fechado' : targetReport.checkinAt ? 'iniciado' : 'planejado';
    targetReport.contractor = checkinUniqueContractors([
      ...targetReport.activities.map(a => a.contractor),
      targetReport.contractor
    ]).join(', ');

    changedReports.push(targetReport);
    totalAdded += addedCount;
    totalUpdated += updatedCount;
    totalRemoved += removedCount;
  });

  // Limpa também eventuais saldos duplicados em diários do dia selecionado que não estavam em scopesByKey
  const changedIds = new Set(changedReports.map(r => r.id));
  checkinReports
    .filter(report => report.workDate === targetDate && !changedIds.has(report.id))
    .forEach(report => {
      const cloned = structuredClone(report);
      const dedupRemoved = checkinConsolidateDuplicateCarryovers(cloned);
      if (dedupRemoved > 0) {
        changedReports.push(cloned);
        totalRemoved += dedupRemoved;
      }
    });

  if (changedReports.length && persist) {
    await checkinPersistReports(changedReports, { silent: true });
  }
  if (deletedReportIds.length && persist) {
    for (const delId of deletedReportIds) {
      await checkinDeleteReportById(delId);
    }
  }
  return { prevDate, lookbackStart, totalAdded, totalUpdated, totalRemoved, changedReports, deletedReportIds };
}

function checkinResolveMigratedStatus(activity, checkinAt, checkoutAt) {
  const rawStatus = String(activity?.status || '').trim();
  const planned = checkinParseNumber(activity?.plannedMeters);
  const executed = checkinParseNumber(activity?.executedMeters);
  // Regra objetiva por metragem: bateu o previsto = Concluído; abaixo do previsto = Parcial
  if (planned > 0 && executed >= planned) return 'Concluído';
  if (planned === 0 && executed > 0) return 'Concluído';
  if (planned > 0 && executed > 0 && executed < planned) return rawStatus === 'Suspenso' ? 'Suspenso' : 'Parcial';
  if (planned > 0 && executed < planned && (checkoutAt || rawStatus === 'Concluído')) {
    return rawStatus === 'Suspenso' ? 'Suspenso' : 'Parcial';
  }
  if (rawStatus && rawStatus !== CHECKIN_EXTRA_LEGACY_STATUS && CHECKIN_STATUS.includes(rawStatus)) {
    // Se já tem check-in ativo mas o status ficou travado em "Não iniciado", corrige para "Iniciado"
    if (rawStatus === 'Não iniciado' && checkinAt && !checkoutAt) return 'Iniciado';
    return rawStatus;
  }
  if (checkoutAt) {
    if (planned > 0 && executed === 0) return 'Parcial';
    return 'Concluído';
  }
  if (checkinAt) return 'Iniciado';
  return 'Não iniciado';
}

function checkinMigrateReportTaskTimes(report) {
  const rawActivities = Array.isArray(report.activities) ? report.activities : [];
  const filteredActivities = rawActivities.filter(activity => !checkinIsGarbageActivity(activity));
  const hasTaskLevelTimes = filteredActivities.some(activity => activity.checkinAt || activity.checkoutAt);
  let cleanedContractors = false;
  const migratedActivities = filteredActivities.map(activity => {
    const isGeneric = !activity.discipline || checkinNormalizeHeader(activity.discipline).includes('geral') || checkinNormalizeHeader(activity.discipline).includes('varias');
    const descNorm = checkinNormalizeHeader([activity.pstItem, activity.scheduleId, activity.location, activity.activity].filter(Boolean).join(' '));
    // Corrige tarefas de duto que mencionam "isolamento de duto" mas tinham sido classificadas como Isolamento
    const isDuctWithInsulation = activity.discipline === 'Isolamento'
      && /\bdutos?\b|\bduct|\bdamper|\bventil/.test(descNorm)
      && (checkinNormalizeHeader(report.discipline).includes('duto') || /\bdutos?\b/.test(descNorm));
    const resolvedDiscipline = (isGeneric || isDuctWithInsulation) ? checkinGetActivityDiscipline(report, { ...activity, discipline: isDuctWithInsulation ? '' : activity.discipline }) : activity.discipline;
    const rawContractor = String(activity.contractor || '').trim();
    const parts = checkinUniqueContractors([rawContractor]);
    const cleanedTaskContractor = parts.length > 1 ? (!activity.checkinAt && !activity.checkoutAt ? '' : parts[0]) : (parts[0] || '');
    if (cleanedTaskContractor !== rawContractor) cleanedContractors = true;
    const resolvedShift = checkinGetActivityShift(report, activity);
    const resolvedCheckinAt = activity.checkinAt || (!hasTaskLevelTimes ? report.checkinAt : '') || '';
    const resolvedCheckoutAt = activity.checkoutAt || (!hasTaskLevelTimes ? report.checkoutAt : '') || '';
    const isExtra = checkinIsExtraActivity(activity);
    const resolvedStatus = checkinResolveMigratedStatus(activity, resolvedCheckinAt, resolvedCheckoutAt);
    if (resolvedStatus !== activity.status || Boolean(activity.isExtra) !== isExtra) {
      cleanedContractors = true;
    }
    return {
      ...activity,
      isExtra,
      status: resolvedStatus,
      contractor: cleanedTaskContractor,
      discipline: resolvedDiscipline || activity.discipline || '',
      shift: resolvedShift,
      checkinAt: resolvedCheckinAt,
      checkoutAt: resolvedCheckoutAt
    };
  });
  const rawReportContractor = String(report.contractor || '').trim();
  const cleanReportContractor = checkinUniqueContractors([
    ...migratedActivities.map(a => a.contractor),
    rawReportContractor
  ]).join(', ');
  if (cleanReportContractor !== rawReportContractor) cleanedContractors = true;
  return {
    ...report,
    contractor: cleanReportContractor,
    _cleanedGarbage: filteredActivities.length !== rawActivities.length || cleanedContractors,
    activities: migratedActivities
  };
}

function checkinActivityTargetCagDh(activity) {
  if (!activity) return '';
  const idStr = String(activity.id || '');
  const idMatch = idStr.match(/-task-cag-0?(\d{1,2})-/i);
  if (idMatch) {
    const num = Number(idMatch[1]);
    if (num >= 1 && num <= 10) return `DH ${String(num).padStart(2, '0')}`;
  }
  const locStr = String(activity.location || '').trim();
  const locMatch = locStr.match(/^CAG\s*0?(\d{1,2})\b/i);
  if (locMatch) {
    const num = Number(locMatch[1]);
    if (num >= 1 && num <= 10) return `DH ${String(num).padStart(2, '0')}`;
  }
  return '';
}

function checkinIsGenericEngineerName(value) {
  const eng = String(value || '').trim();
  return !eng || /^respons[aá]vel\s+a\s+definir$/i.test(eng) || /^selecione/i.test(eng) || eng === '—' || eng === '-';
}

function checkinMergeActivitiesIntoReport(sourceReport, targetReport, movedActivities) {
  movedActivities.forEach(act => {
    const oldPrefix = `${sourceReport.id}-`;
    const newActId = String(act.id || '').startsWith(oldPrefix)
      ? `${targetReport.id}-${String(act.id).slice(oldPrefix.length)}`
      : `${targetReport.id}-task-${checkinSlug(act.scheduleId || act.pstItem || `${act.location}-${act.activity}`)}`;
    const updatedAct = { ...act, id: newActId };
    const dupIdx = targetReport.activities.findIndex(existing =>
      existing.id === newActId
      || (existing.pstItem === updatedAct.pstItem && existing.scheduleId === updatedAct.scheduleId && existing.location === updatedAct.location && existing.activity === updatedAct.activity)
    );
    if (dupIdx >= 0) {
      const saved = targetReport.activities[dupIdx];
      targetReport.activities[dupIdx] = {
        ...updatedAct,
        id: saved.id || updatedAct.id,
        shift: saved.shift || updatedAct.shift || 'Diurno',
        checkinAt: saved.checkinAt || updatedAct.checkinAt || '',
        checkoutAt: saved.checkoutAt || updatedAct.checkoutAt || '',
        contractor: saved.contractor || updatedAct.contractor || '',
        actualCrew: saved.actualCrew ?? updatedAct.actualCrew,
        ptaCount: saved.ptaCount ?? updatedAct.ptaCount,
        forkliftCount: saved.forkliftCount ?? updatedAct.forkliftCount,
        executedMeters: saved.executedMeters || updatedAct.executedMeters || 0,
        status: (saved.status && saved.status !== 'Não iniciado') ? saved.status : updatedAct.status,
        problemCode: saved.problemCode || updatedAct.problemCode || '',
        problemOther: saved.problemOther || updatedAct.problemOther || '',
        notes: saved.notes || updatedAct.notes || ''
      };
    } else {
      targetReport.activities.push(updatedAct);
    }
  });
  targetReport.actualCrew = checkinActualCrewTotal(targetReport);
  targetReport.actualPtaCount = checkinActualPtaTotal(targetReport);
  targetReport.forkliftCount = checkinActualForkliftTotal(targetReport);
  targetReport.contractor = checkinUniqueContractors([
    ...targetReport.activities.map(a => a.contractor),
    targetReport.contractor
  ]).join(', ');
  const checkedIn = targetReport.activities.filter(item => item.checkinAt);
  const checkedOut = targetReport.activities.filter(item => item.checkoutAt);
  targetReport.checkinAt = checkedIn.map(item => item.checkinAt).sort()[0] || targetReport.checkinAt || '';
  targetReport.checkoutAt = targetReport.activities.length && checkedOut.length === targetReport.activities.length
    ? checkedOut.map(item => item.checkoutAt).sort().at(-1) : '';
  targetReport.status = targetReport.checkoutAt ? 'fechado' : targetReport.checkinAt ? 'iniciado' : 'planejado';
  targetReport._cleanedGarbage = true;
}

function checkinReconcileCagReports(reportsList) {
  const list = Array.isArray(reportsList) ? reportsList.map(r => ({ ...r, activities: Array.isArray(r.activities) ? [...r.activities] : [] })) : [];
  const byId = new Map(list.map(r => [r.id, r]));
  const knownEngineerByDh = new Map();
  const knownEngineerByDateDh = new Map();
  list.forEach(r => {
    const eng = String(r.engineer || '').trim();
    if (r.dh && !checkinIsGenericEngineerName(eng)) {
      if (!knownEngineerByDh.has(r.dh)) knownEngineerByDh.set(r.dh, eng);
      if (r.workDate && !knownEngineerByDateDh.has(`${r.workDate}|${r.dh}`)) {
        knownEngineerByDateDh.set(`${r.workDate}|${r.dh}`, eng);
      }
    }
  });

  const removedReportIds = [];
  list.forEach(report => {
    if (!byId.has(report.id)) return;
    const kept = [];
    const movedByDh = new Map();
    (report.activities || []).forEach(activity => {
      const targetDh = checkinActivityTargetCagDh(activity);
      if (targetDh && targetDh !== report.dh) {
        const group = movedByDh.get(targetDh) || [];
        group.push(activity);
        movedByDh.set(targetDh, group);
      } else {
        kept.push(activity);
      }
    });
    if (movedByDh.size) {
      report.activities = kept;
      report.actualCrew = checkinActualCrewTotal(report);
      report.actualPtaCount = checkinActualPtaTotal(report);
      report.forkliftCount = checkinActualForkliftTotal(report);
      report.contractor = checkinUniqueContractors(kept.map(a => a.contractor)).join(', ');
      report._cleanedGarbage = true;

      movedByDh.forEach((movedActivities, targetDh) => {
        let targetReport = [...byId.values()].find(r => r.id !== report.id && r.workDate === report.workDate && r.dh === targetDh && !checkinIsGenericEngineerName(r.engineer))
          || [...byId.values()].find(r => r.id !== report.id && r.workDate === report.workDate && r.dh === targetDh);
        if (!targetReport) {
          const fallbackEng = knownEngineerByDateDh.get(`${report.workDate}|${targetDh}`) || knownEngineerByDh.get(targetDh) || 'Responsável a definir';
          const targetId = checkinReportId(report.workDate, targetDh, fallbackEng);
          targetReport = byId.get(targetId) || checkinCreateReport({
            workDate: report.workDate,
            dh: targetDh,
            engineer: fallbackEng,
            discipline: movedActivities[0]?.discipline || report.discipline || '',
            hcEngineer: fallbackEng,
            shift: report.shift || ''
          });
          byId.set(targetReport.id, targetReport);
        }
        checkinMergeActivitiesIntoReport(report, targetReport, movedActivities);
      });

      if (!report.activities.length) {
        byId.delete(report.id);
        if (report.id) removedReportIds.push(report.id);
        return;
      }
    }

    // Se o relatório ficou com "Responsável a definir" (ex.: vindo de CAG 3 ou CAG 4) e existe engenheiro conhecido para o DH, unifica no diário principal do DH
    if (checkinIsGenericEngineerName(report.engineer) && report.dh) {
      const siblingReport = [...byId.values()].find(r =>
        r.id !== report.id && r.workDate === report.workDate && r.dh === report.dh && !checkinIsGenericEngineerName(r.engineer)
      );
      if (siblingReport) {
        checkinMergeActivitiesIntoReport(report, siblingReport, report.activities || []);
        byId.delete(report.id);
        if (report.id) removedReportIds.push(report.id);
      } else {
        const resolvedEng = knownEngineerByDateDh.get(`${report.workDate}|${report.dh}`) || knownEngineerByDh.get(report.dh);
        if (resolvedEng) {
          const newId = checkinReportId(report.workDate, report.dh, resolvedEng);
          const existingTarget = byId.get(newId);
          if (existingTarget && existingTarget.id !== report.id) {
            checkinMergeActivitiesIntoReport(report, existingTarget, report.activities || []);
            byId.delete(report.id);
            if (report.id) removedReportIds.push(report.id);
          } else if (newId !== report.id) {
            const oldId = report.id;
            byId.delete(oldId);
            if (oldId) removedReportIds.push(oldId);
            report.id = newId;
            report.engineer = resolvedEng;
            report.hcEngineer = resolvedEng;
            report.activities = (report.activities || []).map(act => {
              const oldPrefix = `${oldId}-`;
              return String(act.id || '').startsWith(oldPrefix)
                ? { ...act, id: `${newId}-${String(act.id).slice(oldPrefix.length)}` }
                : act;
            });
            report._cleanedGarbage = true;
            byId.set(newId, report);
          }
        }
      }
    }
  });

  return { reports: [...byId.values()], removedReportIds };
}

function checkinToRow(report) {
  return {
    id: String(report.id),
    work_date: report.workDate,
    dh: report.dh,
    engineer_name: report.engineer,
    data: { ...report, updatedAt: report.updatedAt },
    updated_at: report.updatedAt
  };
}

async function checkinLoadReports({ force = false } = {}) {
  if (checkinLoadedRemote && !force) return checkinReports;
  checkinReports = checkinLoadLocal();
  if (checkinReconcileEngineerAliases(checkinReports)) {
    checkinSaveLocal();
  }
  if (typeof supabaseRestRequest !== 'function' || navigator.onLine === false) {
    checkinLoadedRemote = true;
    return checkinReports;
  }

  try {
    const rows = [];
    let offset = 0;
    while (true) {
      const batch = await supabaseRestRequest(`${CHECKIN_TABLE}?select=*&order=work_date.desc`, {
        flushPending: false,
        headers: { Range: `${offset}-${offset + 999}`, 'Range-Unit': 'items' }
      });
      rows.push(...(Array.isArray(batch) ? batch : []));
      if (!Array.isArray(batch) || batch.length < 1000) break;
      offset += batch.length;
    }
    const testRowIds = [];
    const cleanedRemote = [];
    const rawRemoteList = [];
    (Array.isArray(rows) ? rows : []).forEach(row => {
      const record = checkinFromRow(row);
      if (checkinIsTestReport(record)) {
        if (record.id) testRowIds.push(record.id);
        return;
      }
      rawRemoteList.push(record);
    });
    const { reports: reconciledRemoteList, removedReportIds } = checkinReconcileCagReports(rawRemoteList);
    checkinReconcileEngineerAliases(reconciledRemoteList);
    testRowIds.push(...removedReportIds);
    const remote = new Map();
    reconciledRemoteList.forEach(record => {
      if (record._cleanedGarbage) {
        delete record._cleanedGarbage;
        record.updatedAt = new Date().toISOString();
        cleanedRemote.push(record);
      }
      remote.set(record.id, record);
    });
    if (testRowIds.length) {
      Promise.allSettled(testRowIds.map(id =>
        supabaseRestRequest(`${CHECKIN_TABLE}?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', queueOffline: false })
      )).catch(() => { });
    }
    const pending = [...cleanedRemote];
    checkinReports.forEach(local => {
      delete local._cleanedGarbage;
      const remoteRecord = remote.get(local.id);
      const isPendingLocal = Boolean(local._pendingSync);
      if (isPendingLocal && (!remoteRecord || Date.parse(local.updatedAt || 0) >= Date.parse(remoteRecord.updatedAt || 0))) {
        if (!pending.some(p => p.id === local.id)) pending.push(local);
        remote.set(local.id, local);
      } else if (remoteRecord && Date.parse(local.updatedAt || 0) > Date.parse(remoteRecord.updatedAt || 0)) {
        if (!pending.some(p => p.id === local.id)) pending.push(local);
        remote.set(local.id, local);
      }
    });
    checkinReports = [...remote.values()].sort((a, b) => b.workDate.localeCompare(a.workDate) || a.engineer.localeCompare(b.engineer, 'pt-BR'));
    checkinSaveLocal();
    if (pending.length) {
      try {
        await supabaseRestRequest(`${CHECKIN_TABLE}?on_conflict=id`, {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify(pending.map(item => {
            const clean = { ...item };
            delete clean._pendingSync;
            return checkinToRow(clean);
          }))
        });
        pending.forEach(item => { delete item._pendingSync; });
        checkinSaveLocal();
      } catch (error) {
        console.warn('Há diários locais aguardando sincronização:', error);
      }
    }
  } catch (error) {
    console.warn('Planejamento diário compartilhado indisponível; usando dados locais:', error);
  }
  checkinLoadedRemote = true;
  return checkinReports;
}

async function checkinSyncFromSupabase() {
  checkinLoadedRemote = false;
  await checkinLoadReports({ force: true });
  if (typeof currentPage !== 'undefined' && currentPage === 'checkin') renderCheckIn();
}

async function checkinPersistReports(reports, { silent = false } = {}) {
  const changed = Array.isArray(reports) ? reports : [reports];
  const now = new Date().toISOString();
  const changedById = new Map(changed.map(report => [report.id, { ...report, updatedAt: now, _pendingSync: true }]));
  checkinReports = checkinReports.map(report => changedById.get(report.id) || report);
  changedById.forEach((report, id) => {
    if (!checkinReports.some(item => item.id === id)) checkinReports.push(report);
  });
  checkinReports.sort((a, b) => b.workDate.localeCompare(a.workDate) || a.engineer.localeCompare(b.engineer, 'pt-BR'));
  checkinSaveLocal();

  try {
    if (typeof supabaseRestRequest !== 'function') throw new Error('Supabase ainda não está pronto.');
    const cleanRows = [...changedById.values()].map(report => {
      const clean = { ...report };
      delete clean._pendingSync;
      return checkinToRow(clean);
    });
    await supabaseRestRequest(`${CHECKIN_TABLE}?on_conflict=id`, {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(cleanRows)
    });
    changedById.forEach(report => { delete report._pendingSync; });
    checkinSaveLocal();
    if (!silent) toast('Diário salvo e sincronizado.');
    return true;
  } catch (error) {
    console.warn('Diário salvo localmente; sincronização pendente:', error);
    if (!silent) toast('Diário salvo neste aparelho. A sincronização será retomada quando houver conexão.', true);
    return false;
  }
}

function checkinGetReport(id) {
  return checkinReports.find(report => report.id === id);
}

function checkinParseNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const normalized = String(value ?? '').trim().replace(/\s/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.');
  const number = Number(normalized);
  return Number.isFinite(number) ? number : 0;
}

function checkinNumber(value, digits = 1) {
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: digits }).format(Number(value) || 0);
}

function checkinCreateReport({ workDate, dh, engineer, ...fields }) {
  const id = checkinReportId(workDate, dh, engineer);
  return {
    id, workDate, dh, engineer,
    discipline: fields.discipline || '',
    stage: fields.stage || '',
    front: fields.front || '',
    contractor: fields.contractor || '',
    hcEngineer: fields.hcEngineer || engineer || '',
    supervisor: fields.supervisor || '',
    shift: fields.shift || '',
    hydraulicCrew: Number(fields.hydraulicCrew) || 0,
    ductCrew: Number(fields.ductCrew) || 0,
    isolationCrew: Number(fields.isolationCrew) || 0,
    logisticsCrew: Number(fields.logisticsCrew) || 0,
    actualCrew: Number(fields.actualCrew) || 0,
    actualPtaCount: Number(fields.actualPtaCount) || 0,
    forkliftCount: Number(fields.forkliftCount) || 0,
    teamSize: Number(fields.teamSize) || 0,
    ptaCount: Number(fields.ptaCount) || 0,
    weather: fields.weather || '',
    checkinAt: '', checkoutAt: '', status: 'planejado',
    activities: [], updatedAt: new Date().toISOString()
  };
}

function checkinUniqueOptions(values) {
  return [...new Set(values.map(value => String(value || '').trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function checkinUniqueContractors(values) {
  const list = Array.isArray(values) ? values : [values];
  const seen = new Map();
  list.forEach(item => {
    String(item || '')
      .split(',')
      .map(part => part.trim())
      .filter(part => part && part !== '—' && part !== '-')
      .forEach(part => {
        const key = checkinNormalizeHeader(part);
        if (key && !seen.has(key)) seen.set(key, part);
      });
  });
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function checkinActualCrewTotal(report) {
  return (Array.isArray(report.activities) ? report.activities : []).reduce((sum, activity) => sum + (Number(activity.actualCrew) || 0), 0);
}

function checkinActualPtaTotal(report) {
  return (Array.isArray(report.activities) ? report.activities : []).reduce((sum, a) => sum + (Number(a.ptaCount) || 0), 0);
}

function checkinActualForkliftTotal(report) {
  return (Array.isArray(report.activities) ? report.activities : []).reduce((sum, a) => sum + (Number(a.forkliftCount) || 0), 0);
}

function checkinReportContractorsDisplay(report) {
  const companies = checkinUniqueContractors([
    ...(report.activities || []).map(a => a.contractor),
    report.contractor
  ]);
  return companies.length > 0 ? companies.join(', ') : '—';
}

function checkinUpdateCardTotals(input) {
  const card = input.closest('[data-report-card]');
  if (!card) return;
  const reportId = card.dataset.reportCard;
  const report = checkinCaptureReport(reportId);
  if (!report) return;

  const crewEl = card.querySelector(`[data-meta-crew="${CSS.escape(reportId)}"]`);
  if (crewEl) crewEl.textContent = `${checkinActualCrewTotal(report)} pessoas`;

  const equipEl = card.querySelector(`[data-meta-equip="${CSS.escape(reportId)}"]`);
  if (equipEl) equipEl.textContent = `${checkinActualPtaTotal(report)} PTA · ${checkinActualForkliftTotal(report)} empilhadeira(s)`;

  const contractorEl = card.querySelector(`[data-meta-contractor="${CSS.escape(reportId)}"]`);
  if (contractorEl) contractorEl.textContent = checkinReportContractorsDisplay(report);
}

function checkinNormalizeShift(value) {
  const norm = checkinNormalizeHeader(value);
  if (!norm) return '';
  if (/^noturn|^noite|\bnoturn|\bnoite/.test(norm)) return 'Noturno';
  if (/^diurn|^dia\b|\bdiurn/.test(norm)) return 'Diurno';
  return '';
}

function checkinGetActivityShift(report, activity) {
  const taskShift = checkinNormalizeShift(activity?.shift);
  if (taskShift) return taskShift;
  const reportShift = checkinNormalizeShift(report?.shift);
  return reportShift || 'Diurno';
}

function checkinShiftSelectOptions(selected = '', allLabel = 'Todos') {
  return `<option value="">${allLabel}</option>
    <option value="Diurno" ${selected === 'Diurno' ? 'selected' : ''}>☀️ Diurno</option>
    <option value="Noturno" ${selected === 'Noturno' ? 'selected' : ''}>🌙 Noturno</option>`;
}

function checkinGetActivityDiscipline(report, activity) {
  if (!activity) return report?.discipline || '';
  const taskDiscipline = String(activity.discipline || '').trim();
  const reportDiscipline = String(report?.discipline || '').trim();
  const isGeneric = value => !value || checkinNormalizeHeader(value).includes('geral') || checkinNormalizeHeader(value).includes('varias');
  if (!isGeneric(taskDiscipline)) return taskDiscipline;
  if (!isGeneric(reportDiscipline)) return reportDiscipline;

  const description = checkinNormalizeHeader([
    activity.pstItem, activity.scheduleId, activity.location, activity.activity
  ].filter(Boolean).join(' '));
  // Verifica Duto antes de Isolamento para que "isolamento de duto" em frentes de duto não vire Isolamento
  if (/\bdutos?\b|\bduct|\bdamper|\bventil/.test(description)) return 'Duto';
  if (/tubul|hidraul|hidrante|dreno|esgoto|agua|bomba|sprinkler/.test(description)) return 'Hidráulica';
  if (/isolamento|isolante|armaflex|cladding|manta/.test(description)) return 'Isolamento';
  if (/logistica|recebimento|movimentacao|transporte|descarga/.test(description)) return 'Logística';
  return taskDiscipline || reportDiscipline || '';
}

function checkinAllDisciplines() {
  const found = (Array.isArray(checkinReports) ? checkinReports : []).flatMap(report =>
    (report.activities || []).map(activity => checkinGetActivityDiscipline(report, activity))
  ).filter(Boolean);
  return checkinUniqueOptions([...CHECKIN_DISCIPLINES, ...found]);
}

function checkinCompanies() {
  const fromWorkforce = (typeof workforce !== 'undefined' && Array.isArray(workforce))
    ? workforce.map(person => person?.company)
    : [];
  const fromReports = (Array.isArray(checkinReports))
    ? checkinReports.flatMap(report => [
      report?.contractor,
      ...(Array.isArray(report?.activities) ? report.activities.map(a => a?.contractor) : [])
    ])
    : [];
  return checkinUniqueContractors([...fromWorkforce, ...fromReports]);
}

function checkinEngineers() {
  const activeUsers = typeof userApprovals !== 'undefined' && Array.isArray(userApprovals)
    ? userApprovals
      .filter(user => ['approved', 'active'].includes(String(user?.status || '').toLowerCase()))
      .filter(user => {
        const role = typeof normalizeAccessRole === 'function'
          ? normalizeAccessRole(user.role || user.accessRole || user.access_role)
          : checkinNormalizeHeader(user.role || user.accessRole || user.access_role);
        return role === 'engenheiro';
      })
      .map(user => user?.name)
    : [];
  const signedIn = typeof currentUser !== 'undefined' && currentUser ? currentUser.name : '';
  return checkinUniqueOptions([...activeUsers, signedIn]);
}

function checkinBuildCanonicalEngineerPool(reports = checkinReports) {
  const canonicalPool = [];
  const addCandidate = (raw) => {
    const clean = String(raw || '').trim();
    if (!clean || checkinIsGenericEngineerName(clean)) return;
    const resolved = checkinMatchCanonicalEngineer(clean, canonicalPool);
    if (!canonicalPool.some(item => checkinNormalizeHeader(item) === checkinNormalizeHeader(resolved))) {
      canonicalPool.push(resolved);
    }
  };

  checkinEngineers().forEach(addCandidate);

  const reportNames = (Array.isArray(reports) ? reports : [])
    .flatMap(r => [r?.engineer, r?.hcEngineer])
    .map(v => String(v || '').trim())
    .filter(v => v && !checkinIsGenericEngineerName(v))
    .sort((a, b) => {
      const capsDiff = Number(checkinIsAllCapsName(a)) - Number(checkinIsAllCapsName(b));
      if (capsDiff !== 0) return capsDiff;
      return checkinEngineerTokens(a).length - checkinEngineerTokens(b).length;
    });
  reportNames.forEach(addCandidate);
  return canonicalPool;
}

function checkinResolveCanonicalEngineer(rawName, reports = checkinReports) {
  const clean = String(rawName || '').trim();
  if (!clean || checkinIsGenericEngineerName(clean)) return clean;
  const pool = checkinBuildCanonicalEngineerPool(reports);
  return checkinMatchCanonicalEngineer(clean, pool);
}

function checkinEngineerMatchesFilter(reportEngineer, filterValue) {
  const filterClean = String(filterValue || '').trim();
  if (!filterClean) return true;
  const repClean = String(reportEngineer || '').trim();
  if (!repClean) return false;
  if (repClean === filterClean) return true;
  const repNorm = checkinNormalizeHeader(repClean);
  const filterNorm = checkinNormalizeHeader(filterClean);
  if (repNorm && repNorm === filterNorm) return true;
  if (checkinIsGenericEngineerName(repClean) || checkinIsGenericEngineerName(filterClean)) return false;
  const repTokens = checkinEngineerTokens(repClean);
  const filterTokens = checkinEngineerTokens(filterClean);
  if (repTokens.length >= 2 && filterTokens.length >= 2 && repTokens[0] === filterTokens[0]) {
    const shorter = repTokens.length <= filterTokens.length ? repTokens : filterTokens;
    const longerSet = new Set(repTokens.length <= filterTokens.length ? filterTokens : repTokens);
    if (shorter.every(t => longerSet.has(t))) return true;
  }
  return false;
}

function checkinFindReportForScope(workDate, dh, engineer) {
  const canonical = checkinResolveCanonicalEngineer(engineer);
  const exactId = checkinReportId(workDate, dh, canonical);
  const byId = checkinGetReport(exactId);
  if (byId) return byId;
  const rawId = checkinReportId(workDate, dh, engineer);
  if (rawId !== exactId) {
    const byRawId = checkinGetReport(rawId);
    if (byRawId) return byRawId;
  }
  return checkinReports.find(report =>
    report.workDate === workDate
    && report.dh === dh
    && checkinEngineerMatchesFilter(report.engineer, canonical)
  ) || null;
}

function checkinEnsureActivityVisibleInDailyFilters(report, activity) {
  if (!report) return;
  const reportEngineer = String(report.engineer || '').trim();
  if (checkinEngineerFilter) {
    checkinEngineerFilter = reportEngineer;
  }
  if (checkinDhFilter && checkinDhFilter !== report.dh) {
    checkinDhFilter = '';
  }
  if (activity) {
    if (checkinDisciplineFilter && checkinGetActivityDiscipline(report, activity) !== checkinDisciplineFilter) {
      checkinDisciplineFilter = '';
    }
    if (checkinShiftFilter && checkinGetActivityShift(report, activity) !== checkinShiftFilter) {
      checkinShiftFilter = '';
    }
    if (checkinAreaFilter && checkinExtractAreaLabel(report, activity) !== checkinAreaFilter) {
      checkinAreaFilter = '';
    }
    if (checkinCompanyFilter && !(report.contractor === checkinCompanyFilter || activity.contractor === checkinCompanyFilter)) {
      checkinCompanyFilter = '';
    }
  }
}

function checkinAvailableEngineers() {
  const pool = checkinBuildCanonicalEngineerPool(checkinReports);
  return checkinUniqueOptions(pool);
}

function checkinEngineerTokens(name) {
  const stop = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
  return checkinNormalizeHeader(name)
    .split(/\s+/)
    .filter(token => token && !stop.has(token));
}

function checkinIsAllCapsName(name) {
  const str = String(name || '').trim();
  return Boolean(str) && str === str.toUpperCase() && str !== str.toLowerCase();
}

function checkinMatchCanonicalEngineer(rawName, canonicalList) {
  const clean = String(rawName || '').trim();
  if (!clean || checkinIsGenericEngineerName(clean)) return clean;
  const norm = checkinNormalizeHeader(clean);
  const exact = canonicalList.find(item => checkinNormalizeHeader(item) === norm);
  if (exact) return exact;

  const tokens = checkinEngineerTokens(clean);
  if (tokens.length < 2) return clean;

  const matches = canonicalList.filter(candidate => {
    const candTokens = checkinEngineerTokens(candidate);
    if (candTokens.length < 2 || candTokens[0] !== tokens[0]) return false;
    const shorter = candTokens.length <= tokens.length ? candTokens : tokens;
    const longerSet = new Set(candTokens.length <= tokens.length ? tokens : candTokens);
    return shorter.every(t => longerSet.has(t));
  });
  return matches.length === 1 ? matches[0] : clean;
}

function checkinReconcileEngineerAliases(reports) {
  if (!Array.isArray(reports) || !reports.length) return false;
  const canonicalPool = [];
  const addCandidate = (raw) => {
    const clean = String(raw || '').trim();
    if (!clean || checkinIsGenericEngineerName(clean)) return;
    const resolved = checkinMatchCanonicalEngineer(clean, canonicalPool);
    if (!canonicalPool.some(item => checkinNormalizeHeader(item) === checkinNormalizeHeader(resolved))) {
      canonicalPool.push(resolved);
    }
  };

  checkinEngineers().forEach(addCandidate);

  const reportNames = reports
    .flatMap(r => [r?.engineer, r?.hcEngineer])
    .map(v => String(v || '').trim())
    .filter(v => v && !checkinIsGenericEngineerName(v))
    .sort((a, b) => {
      const capsDiff = Number(checkinIsAllCapsName(a)) - Number(checkinIsAllCapsName(b));
      if (capsDiff !== 0) return capsDiff;
      return checkinEngineerTokens(a).length - checkinEngineerTokens(b).length;
    });
  reportNames.forEach(addCandidate);

  let changedAny = false;
  reports.forEach(report => {
    if (!report) return;
    const curEng = String(report.engineer || '').trim();
    if (curEng && !checkinIsGenericEngineerName(curEng)) {
      const nextEng = checkinMatchCanonicalEngineer(curEng, canonicalPool);
      if (nextEng && nextEng !== curEng) {
        report.engineer = nextEng;
        report._cleanedGarbage = true;
        changedAny = true;
      }
    }
    const curHc = String(report.hcEngineer || '').trim();
    if (curHc && !checkinIsGenericEngineerName(curHc)) {
      const nextHc = checkinMatchCanonicalEngineer(curHc, canonicalPool);
      if (nextHc && nextHc !== curHc) {
        report.hcEngineer = nextHc;
        report._cleanedGarbage = true;
        changedAny = true;
      }
    }
  });
  return changedAny;
}

function checkinResponsibleOptions(currentValue = '') {
  const fromUsers = checkinEngineers();
  const fromReports = (Array.isArray(checkinReports)
    ? checkinReports.flatMap(report => [report?.engineer, report?.hcEngineer])
    : [])
    .map(v => String(v || '').trim())
    .filter(v => v && !checkinIsGenericEngineerName(v))
    .sort((a, b) => {
      const capsDiff = Number(checkinIsAllCapsName(a)) - Number(checkinIsAllCapsName(b));
      if (capsDiff !== 0) return capsDiff;
      return checkinEngineerTokens(a).length - checkinEngineerTokens(b).length;
    });

  const canonical = [];
  const seen = new Map();
  [...fromUsers, ...fromReports, currentValue].forEach(raw => {
    const clean = String(raw || '').trim();
    if (!clean || checkinIsGenericEngineerName(clean)) return;
    const resolved = checkinMatchCanonicalEngineer(clean, canonical);
    const key = checkinNormalizeHeader(resolved);
    if (!key || seen.has(key)) return;
    seen.set(key, resolved);
    canonical.push(resolved);
  });
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function checkinResponsibleSelectOptionsHtml(currentValue = '') {
  const rawCurrent = checkinIsGenericEngineerName(currentValue) ? '' : String(currentValue || '').trim();
  const options = checkinResponsibleOptions(rawCurrent);
  const cleanCurrent = rawCurrent ? checkinMatchCanonicalEngineer(rawCurrent, options) : '';
  const currentKey = checkinNormalizeHeader(cleanCurrent);
  return [
    `<option value="" ${!cleanCurrent ? 'selected' : ''}>Responsável a definir</option>`,
    ...options.map(name => `<option value="${esc(name)}" ${currentKey && checkinNormalizeHeader(name) === currentKey ? 'selected' : ''}>${esc(name)}</option>`),
    `<option value="__custom__">+ Outro responsável (digitar)...</option>`
  ].join('');
}

const CHECKIN_DEFAULT_SUBAREAS = [
  { id: 'corredor-pdu', name: 'CORREDOR PDU' },
  { id: 'salas-eletricas', name: 'SALAS ELÉTRICAS' }
];

function checkinExtraSectors() {
  const sectors = [];
  const seenKeys = new Set();
  const pushSector = (sector) => {
    const id = String(sector?.id || '').trim();
    const name = String(sector?.name || '').trim();
    if (!id || !name) return;
    const nameKey = checkinSlug(name);
    const idKey = checkinSlug(id);
    if (seenKeys.has(idKey) || seenKeys.has(nameKey)) return;
    seenKeys.add(idKey);
    seenKeys.add(nameKey);
    sectors.push({ ...sector, id, name });
  };
  if (typeof spoolGetAvailableSectors === 'function') {
    const items = typeof spoolGetAllControlItems === 'function'
      ? spoolGetAllControlItems()
      : (typeof spoolDb !== 'undefined' ? spoolDb : []);
    spoolGetAvailableSectors(items).forEach(pushSector);
  }
  CHECKIN_DEFAULT_SUBAREAS.forEach(pushSector);
  return sectors;
}

function checkinExtraSectorOptions(selected = '') {
  const sectors = checkinExtraSectors();
  return `<option value="">Selecione um setor</option>${sectors.map(sector =>
    `<option value="${esc(sector.id)}" ${selected === sector.id ? 'selected' : ''}>${esc(sector.name)}</option>`
  ).join('')}`;
}

function checkinExtraSectorFromForm(value) {
  return checkinExtraSectors().find(sector => sector.id === String(value || '')) || null;
}

function checkinExtraSubAreas() {
  const subAreas = [];
  const seenKeys = new Set();
  const pushSubArea = (subArea) => {
    const id = String(subArea?.id || '').trim();
    const name = String(subArea?.name || '').trim();
    if (!id || !name) return;
    const nameKey = checkinSlug(name);
    const idKey = checkinSlug(id);
    if (seenKeys.has(idKey) || seenKeys.has(nameKey)) return;
    seenKeys.add(idKey);
    seenKeys.add(nameKey);
    subAreas.push({ id, name });
  };
  if (typeof spoolGetAvailableSubAreas === 'function') {
    const items = typeof spoolGetAllControlItems === 'function'
      ? spoolGetAllControlItems()
      : (typeof spoolDb !== 'undefined' ? spoolDb : []);
    spoolGetAvailableSubAreas(items, 'all').forEach(pushSubArea);
  }
  CHECKIN_DEFAULT_SUBAREAS.forEach(pushSubArea);
  return subAreas;
}

function checkinExtraSubAreaOptions(selected = '') {
  const subAreas = checkinExtraSubAreas();
  return `<option value="">Selecione uma subárea</option>${subAreas.map(subArea =>
    `<option value="${esc(subArea.id)}" ${selected === subArea.id ? 'selected' : ''}>${esc(subArea.name)}</option>`
  ).join('')}`;
}

function checkinExtraSubAreaFromForm(value) {
  return checkinExtraSubAreas().find(subArea => subArea.id === String(value || '')) || null;
}

function checkinComposeExtraLocation(rawLocation, subArea, sector) {
  const parts = [];
  const seen = new Set();
  [rawLocation, subArea?.name, sector?.name].forEach(value => {
    const clean = String(value || '').trim();
    if (!clean) return;
    const key = checkinSlug(clean);
    if (seen.has(key)) return;
    seen.add(key);
    parts.push(clean);
  });
  return parts.join(' - ');
}

function checkinNormalizeDataHall(value) {
  const raw = String(value || '').trim();
  const cagMatch = raw.match(/^CAG\s*0?(\d{1,2})\b/i);
  if (cagMatch) {
    const cagNumber = Number(cagMatch[1]);
    return cagNumber >= 1 && cagNumber <= 10 ? `DH ${String(cagNumber).padStart(2, '0')}` : '';
  }
  const match = raw.match(/^(?:DH|DATA\s*HALL)?\s*0?(\d{1,2})$/i);
  const number = match ? Number(match[1]) : 0;
  return number >= 1 && number <= 10 ? `DH ${String(number).padStart(2, '0')}` : '';
}

function checkinSelectOptions(values, selected, allLabel) {
  return `<option value="">${allLabel}</option>${values.map(value => `<option value="${esc(value)}" ${selected === value ? 'selected' : ''}>${esc(value)}</option>`).join('')}`;
}

function checkinStatusClass(status) {
  return status === 'Concluído' ? 'complete' : status === 'Iniciado' ? 'running' : status === 'Parcial' ? 'partial' : status === 'Suspenso' ? 'suspended' : status === 'Extra (não programada)' ? 'extra' : 'not-started';
}

function checkinCanManagePlanning() {
  return typeof isAdmin === 'function' && isAdmin();
}

function checkinCanDeletePlanning() {
  return typeof isMasterUser === 'function' && isMasterUser();
}

function checkinSyncFiltersFromDom() {
  const isIsoDate = val => typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
  const dailyDateEl = document.querySelector('[data-checkin-daily-date]');
  if (dailyDateEl && isIsoDate(dailyDateEl.value)) {
    checkinSelectedDate = dailyDateEl.value.trim();
  }
  const planStartEl = document.querySelector('[data-checkin-plan-start]');
  if (planStartEl && isIsoDate(planStartEl.value)) {
    checkinPlanStart = planStartEl.value.trim();
  }
  const planEndEl = document.querySelector('[data-checkin-plan-end]');
  if (planEndEl && isIsoDate(planEndEl.value)) {
    checkinPlanEnd = planEndEl.value.trim();
  }
  const curveStartEl = document.querySelector('[data-checkin-curve-start]');
  if (curveStartEl && isIsoDate(curveStartEl.value)) {
    checkinCurveStart = curveStartEl.value.trim();
  }
  const curveEndEl = document.querySelector('[data-checkin-curve-end]');
  if (curveEndEl && isIsoDate(curveEndEl.value)) {
    checkinCurveEnd = curveEndEl.value.trim();
  }
  const summaryStartEl = document.querySelector('[data-checkin-summary-start]');
  if (summaryStartEl && isIsoDate(summaryStartEl.value)) {
    checkinSummaryStart = summaryStartEl.value.trim();
  }
  const summaryEndEl = document.querySelector('[data-checkin-summary-end]');
  if (summaryEndEl && isIsoDate(summaryEndEl.value)) {
    checkinSummaryEnd = summaryEndEl.value.trim();
  }
}

function checkinComputeDailyView() {
  const dayReports = checkinReports.filter(report => report.workDate === checkinSelectedDate);
  const companies = checkinCompanies();
  const visibleReports = dayReports
    .map(report => {
      if (!checkinDisciplineFilter && !checkinShiftFilter && !checkinAreaFilter) return report;
      const filteredActivities = (report.activities || []).filter(activity =>
        (!checkinDisciplineFilter || checkinGetActivityDiscipline(report, activity) === checkinDisciplineFilter)
        && (!checkinShiftFilter || checkinGetActivityShift(report, activity) === checkinShiftFilter)
        && (!checkinAreaFilter || checkinExtractAreaLabel(report, activity) === checkinAreaFilter)
      );
      if (!filteredActivities.length) return null;
      return { ...report, activities: filteredActivities };
    })
    .filter(Boolean)
    .filter(report =>
      checkinEngineerMatchesFilter(report.engineer, checkinEngineerFilter)
      && (!checkinDhFilter || report.dh === checkinDhFilter)
      && (!checkinCompanyFilter || (report.contractor === checkinCompanyFilter || (report.activities || []).some(a => a.contractor === checkinCompanyFilter)))
    );
  const totalPlanned = visibleReports.reduce((sum, report) => sum + report.activities.reduce((total, activity) => total + checkinParseNumber(activity.plannedMeters), 0), 0);
  const totalExecuted = visibleReports.reduce((sum, report) => sum + report.activities.reduce((total, activity) => total + checkinParseNumber(activity.executedMeters), 0), 0);
  const totalRemaining = Math.max(0, Math.round((totalPlanned - totalExecuted) * 100) / 100);
  const openReports = visibleReports.filter(report => !report.checkoutAt).length;
  const recurrenceIndex = checkinBuildWeeklyRecurrenceIndex(checkinSelectedDate);

  // Resumo acumulado da semana para o recorte atual (ex.: CAG 4, DH 04, ou tudo)
  const { start: weekStart, end: weekEnd } = checkinWeekBounds(checkinSelectedDate);
  let weekPlanned = 0;
  let weekExecuted = 0;
  const weekUniqueKeys = new Set();
  checkinReports
    .filter(r => r.workDate >= weekStart && r.workDate <= weekEnd)
    .filter(r => checkinEngineerMatchesFilter(r.engineer, checkinEngineerFilter) && (!checkinDhFilter || r.dh === checkinDhFilter))
    .forEach(r => {
      (r.activities || []).forEach(a => {
        if (checkinDisciplineFilter && checkinGetActivityDiscipline(r, a) !== checkinDisciplineFilter) return;
        if (checkinShiftFilter && checkinGetActivityShift(r, a) !== checkinShiftFilter) return;
        if (checkinAreaFilter && checkinExtractAreaLabel(r, a) !== checkinAreaFilter) return;
        if (checkinCompanyFilter && (a.contractor ? a.contractor !== checkinCompanyFilter : r.contractor !== checkinCompanyFilter)) return;
        weekPlanned += checkinActivityOriginalPlannedMeters(a);
        weekExecuted += checkinParseNumber(a.executedMeters);
        const key = checkinActivityRecurrenceKey(r.dh, a);
        if (key) weekUniqueKeys.add(key);
      });
    });
  weekPlanned = Math.round(weekPlanned * 100) / 100;
  weekExecuted = Math.round(weekExecuted * 100) / 100;
  const weekRemaining = Math.max(0, Math.round((weekPlanned - weekExecuted) * 100) / 100);
  const weekPct = weekPlanned > 0 ? Math.round((weekExecuted / weekPlanned) * 100) : (weekExecuted > 0 ? 100 : 0);
  const weekSummary = {
    start: weekStart,
    end: weekEnd,
    planned: weekPlanned,
    executed: weekExecuted,
    remaining: weekRemaining,
    pct: weekPct,
    uniqueCount: weekUniqueKeys.size
  };

  return { visibleReports, companies, totalPlanned, totalExecuted, totalRemaining, openReports, recurrenceIndex, weekSummary };
}

async function renderCheckIn() {
  const app = document.getElementById('app');
  if (!app) return;
  checkinSyncFiltersFromDom();
  if (!checkinLoadedRemote) {
    app.innerHTML = '<div class="checkin-loading">Carregando planejamento diário…</div>';
  }
  await checkinLoadReports();
  if (checkinActiveTab === 'diario' || checkinActiveTab === 'mapa') {
    await checkinSyncCarryoverFromPreviousDay(checkinSelectedDate, { persist: true });
  }

  const engineers = checkinUniqueOptions(checkinReports.map(report => report.engineer));
  const dataHalls = CHECKIN_DATA_HALLS;
  const areas = checkinAllAreas();
  const disciplines = checkinAllDisciplines();
  const availableCompanies = checkinCompanies();
  if (checkinEngineerFilter && !engineers.includes(checkinEngineerFilter)) {
    const matchedEngineer = engineers.find(eng => checkinEngineerMatchesFilter(eng, checkinEngineerFilter));
    checkinEngineerFilter = matchedEngineer || '';
  }
  if (checkinAreaFilter && !areas.includes(checkinAreaFilter)) {
    checkinAreaFilter = '';
  }
  if (checkinDisciplineFilter && !disciplines.includes(checkinDisciplineFilter)) {
    checkinDisciplineFilter = '';
  }
  if (checkinCompanyFilter && !availableCompanies.includes(checkinCompanyFilter)) {
    checkinCompanyFilter = '';
  }
  const { visibleReports, companies, totalPlanned, totalExecuted, totalRemaining, openReports, recurrenceIndex, weekSummary } = checkinComputeDailyView();
  const canManagePlanning = checkinCanManagePlanning();

  app.innerHTML = `
    ${pageHeader('Check-in e Check-out Diário', 'Planeje as frentes por engenheiro e acompanhe o executado, desvios e Curva S.', 'PRODUÇÃO DE CAMPO', `<button class="button button-dark" onclick="checkinOpenReportPDF()">${icon('print')} Relatório PDF + Curva S</button><button class="button button-outline" onclick="checkinDownloadTemplate()">${icon('download')} Modelo semanal</button>${canManagePlanning ? `<button class="button button-green" onclick="checkinOpenImport()">${icon('upload')} Importar semana</button>` : ''}`)}
    <nav class="checkin-tabs" aria-label="Seções de check-in">
      <button class="${checkinActiveTab === 'diario' ? 'active' : ''}" onclick="checkinSetTab('diario')">Diário de campo</button>
      <button class="${checkinActiveTab === 'mapa' ? 'active' : ''}" onclick="checkinSetTab('mapa')">🗺️ Mapa de atividades</button>
      <button class="${checkinActiveTab === 'resumo' ? 'active' : ''}" onclick="checkinSetTab('resumo')">Acumulado (Semana / Áreas)</button>
      <button class="${checkinActiveTab === 'planejamento' ? 'active' : ''}" onclick="checkinSetTab('planejamento')">Planejamento</button>
      <button class="${checkinActiveTab === 'curva' ? 'active' : ''}" onclick="checkinSetTab('curva')">Curva S</button>
    </nav>
    ${checkinActiveTab === 'diario' ? checkinRenderDaily(visibleReports, engineers, dataHalls, areas, disciplines, companies, totalPlanned, totalExecuted, totalRemaining, openReports, recurrenceIndex, weekSummary) : ''}
    ${checkinActiveTab === 'mapa' && typeof checkinRenderMap === 'function' ? checkinRenderMap(engineers, dataHalls, areas, disciplines, companies) : ''}
    ${checkinActiveTab === 'resumo' ? checkinRenderSummary(engineers, dataHalls, areas, disciplines, companies) : ''}
    ${checkinActiveTab === 'planejamento' ? checkinRenderPlanning(engineers, dataHalls, disciplines, companies) : ''}
    ${checkinActiveTab === 'curva' ? checkinRenderCurve(engineers, dataHalls, disciplines, companies) : ''}
  `;
  document.querySelectorAll('.checkin-note-input, .checkin-inline-textarea').forEach(checkinResizeNote);
  if (typeof hydrateIcons === 'function') hydrateIcons();
}

function checkinRenderDailyResults(reports, companies, planned, executed, openReports, totalRemaining = Math.max(0, Math.round((planned - executed) * 100) / 100), recurrenceIndex = null, weekSummary = null) {
  const recIndex = recurrenceIndex || checkinBuildWeeklyRecurrenceIndex(checkinSelectedDate);
  const scopeLabel = [checkinAreaFilter, checkinDhFilter, checkinDisciplineFilter, checkinEngineerFilter].filter(Boolean).join(' · ') || 'Obra geral';
  const weekBannerHtml = weekSummary && (weekSummary.planned > 0 || weekSummary.executed > 0)
    ? `<section class="checkin-week-banner">
        <div class="checkin-week-banner-stats">
          <span><strong>📅 Acumulado da semana (${checkinFormatDate(weekSummary.start)} a ${checkinFormatDate(weekSummary.end)}) — ${esc(scopeLabel)}:</strong></span>
          <span>Programado: <strong>${checkinNumber(weekSummary.planned)} m</strong></span>
          <span>Instalado: <strong style="color:#15803d;">${checkinNumber(weekSummary.executed)} m (${weekSummary.pct}%)</strong></span>
          <span>Falta: <strong style="color:${weekSummary.remaining > 0 ? '#b45309' : '#15803d'};">${checkinNumber(weekSummary.remaining)} m</strong></span>
        </div>
        <button class="button button-outline compact" onclick="checkinOpenSummaryFromDaily()">Ver detalhamento por atividade / área</button>
      </section>`
    : '';
  return `
    <section class="checkin-metrics">
      <article><small>ATIVIDADES DO DIA</small><strong>${reports.reduce((sum, report) => sum + report.activities.length, 0)}</strong></article>
      <article><small>PLANEJADO (DIA)</small><strong>${checkinNumber(planned)} m</strong></article>
      <article><small>EXECUTADO (DIA)</small><strong>${checkinNumber(executed)} m</strong></article>
      <article><small>FALTA (DIA)</small><strong style="color:${totalRemaining > 0 ? '#b45309' : '#15803d'}">${checkinNumber(totalRemaining)} m</strong></article>
      <article><small>DIÁRIOS EM ABERTO</small><strong>${openReports}</strong></article>
    </section>
    ${weekBannerHtml}
    ${reports.length ? reports.map(report => checkinRenderDailyReport(report, companies, recIndex)).join('') : `<section class="checkin-empty"><span>${icon('calendar')}</span><h2>Nenhuma atividade planejada para ${checkinFormatDate(checkinSelectedDate)}</h2><p>Importe a planilha semanal ou cadastre uma atividade planejada para abrir o diário de campo.</p><button class="button button-green" onclick="checkinSetTab('planejamento')">Abrir planejamento</button></section>`}
  `;
}

function checkinRenderDaily(reports, engineers, dataHalls, areas, disciplines, companies, planned, executed, totalRemaining, openReports, recurrenceIndex, weekSummary) {
  return `
    <section class="checkin-filter-panel">
      <label><span>Data do diário</span><input type="date" data-checkin-daily-date value="${checkinSelectedDate}" oninput="checkinSetDay(this.value)" onchange="checkinSetDay(this.value)"></label>
      <label><span>Turno</span><select onchange="checkinSetDailyFilter('shift', this.value)">${checkinShiftSelectOptions(checkinShiftFilter, 'Todos')}</select></label>
      <label><span>Disciplina</span><select onchange="checkinSetDailyFilter('discipline', this.value)">${checkinSelectOptions(disciplines, checkinDisciplineFilter, 'Todas')}</select></label>
      <label><span>Empresa</span><select onchange="checkinSetDailyFilter('company', this.value)">${checkinSelectOptions(companies, checkinCompanyFilter, 'Todas')}</select></label>
      <label><span>Engenheiro</span><select onchange="checkinSetDailyFilter('engineer', this.value)">${checkinSelectOptions(engineers, checkinEngineerFilter, 'Todos')}</select></label>
      <label><span>Data Hall</span><select onchange="checkinSetDailyFilter('dh', this.value)">${checkinSelectOptions(dataHalls, checkinDhFilter, 'Todos')}</select></label>
      <label><span>Área / CAG</span><select onchange="checkinSetDailyFilter('area', this.value)">${checkinSelectOptions(areas, checkinAreaFilter, 'Todas')}</select></label>
      <button class="button button-outline" onclick="checkinOpenStandaloneExtra()">Planejar atividade extra</button>
      <button class="button button-outline" onclick="checkinLoadReports({force:true}).then(renderCheckIn)">${icon('refresh')} Atualizar</button>
      <button class="button button-outline" onclick="checkinCopyDayWhatsApp('checkin')">Copiar check-ins do dia</button>
      <button class="button button-outline" onclick="checkinCopyDayWhatsApp('checkout')">Copiar checkouts do dia</button>
      <button class="button button-dark" onclick="checkinOpenReportPDF('checkin')">${icon('print')} PDF Check-in + Curva S</button>
      <button class="button button-outline" onclick="checkinOpenWeeklyCheckoutPDF()" title="Abre o PDF de Check-out (Acompanhamento Semanal) com Planejado x Executado por dia da semana e motivos de desvio">${icon('print')} PDF Check-out (Acompanhamento)</button>
    </section>
    <div id="checkinDailyResults">
      ${checkinRenderDailyResults(reports, companies, planned, executed, openReports, totalRemaining, recurrenceIndex, weekSummary)}
    </div>
  `;
}

function checkinRenderDailyReport(report, companies = checkinCompanies(), recurrenceIndex = null) {
  const totalPlanned = report.activities.reduce((sum, activity) => sum + checkinParseNumber(activity.plannedMeters), 0);
  const totalExecuted = report.activities.reduce((sum, activity) => sum + checkinParseNumber(activity.executedMeters), 0);
  const checkinCount = report.activities.filter(activity => activity.checkinAt).length;
  const checkoutCount = report.activities.filter(activity => activity.checkoutAt).length;
  const allCheckedOut = report.activities.length > 0 && checkoutCount === report.activities.length;
  const overallStatus = allCheckedOut ? 'Fechado' : checkinCount ? `Iniciado ${checkinCount}/${report.activities.length}` : 'Planejado';
  const uniqueCardDisciplines = checkinUniqueOptions(report.activities.map(a => checkinGetActivityDiscipline(report, a)).filter(Boolean));
  const displayDiscipline = uniqueCardDisciplines.length === 1 ? uniqueCardDisciplines[0] : (report.discipline || 'Geral / várias');
  const rawResponsible = checkinIsGenericEngineerName(report.hcEngineer)
    ? (checkinIsGenericEngineerName(report.engineer) ? '' : report.engineer)
    : report.hcEngineer;
  const isUndefinedResponsible = checkinIsGenericEngineerName(report.engineer);
  const responsibleOptionsHtml = checkinResponsibleSelectOptionsHtml(rawResponsible);

  return `<article class="checkin-report-card" data-report-card="${esc(report.id)}">
    <header class="checkin-report-head">
      <div><div class="checkin-report-eyebrow"><span class="checkin-dh-badge">${esc(report.dh || 'DH não informado')}</span><span class="checkin-disc-badge">${esc(displayDiscipline)}</span></div>${isUndefinedResponsible
      ? `<div class="checkin-report-resp-picker"><select class="checkin-head-resp-select" aria-label="Selecionar responsável" onchange="checkinOnReportResponsibleChange(this, '${esc(report.id)}')">${responsibleOptionsHtml}</select></div>`
      : `<h2>${esc(report.engineer)}</h2>`}<p>${esc(report.stage || 'Etapa não informada')}</p></div>
      <span class="checkin-report-state ${allCheckedOut ? 'closed' : checkinCount ? 'running' : ''}">${overallStatus}</span>
    </header>
    <div class="checkin-report-meta">
      <span><small>Empreiteira</small><strong data-meta-contractor="${esc(report.id)}">${esc(checkinReportContractorsDisplay(report))}</strong></span>
      <span><small>Responsável HC</small><select class="checkin-meta-input checkin-meta-select ${!rawResponsible ? 'is-undefined' : ''}" aria-label="Responsável HC" onchange="checkinOnReportResponsibleChange(this, '${esc(report.id)}')">${responsibleOptionsHtml}</select></span>
      <span><small>Efetivo total</small><strong data-meta-crew="${esc(report.id)}">${checkinActualCrewTotal(report)} pessoas</strong></span>
      <span><small>Equipamentos (total)</small><strong data-meta-equip="${esc(report.id)}">${checkinActualPtaTotal(report)} PTA · ${checkinActualForkliftTotal(report)} empilhadeira(s)</strong></span>
      <span><small>Supervisor</small><input class="checkin-meta-input" data-report-id="${esc(report.id)}" data-header-field="supervisor" type="text" value="${esc(report.supervisor || '')}" placeholder="Nome do supervisor" onchange="checkinAutoSaveReport('${esc(report.id)}')"></span>
      <span><small>Atividades com entrada / saida</small><strong>${checkinCount} / ${checkoutCount} de ${report.activities.length}</strong></span>
    </div>
    <div class="checkin-activity-table-wrap"><table class="checkin-activity-table">
      <thead><tr><th>Item / cronograma</th><th>Local e atividade</th><th>Un.</th><th>Prev. dia</th><th>Exec. dia</th><th>%</th><th>Status</th><th>Cod. problema</th><th>Observacao</th><th>Efetivo / Check-in por tarefa</th>${checkinCanDeletePlanning() ? '<th>Excluir</th>' : ''}</tr></thead>
      <tbody>${report.activities.map(activity => checkinRenderActivityRow(report, activity, companies, recurrenceIndex)).join('')}</tbody>
      <tfoot><tr><th colspan="3">Total do diário · ${esc(report.dh || 'DH')}</th><th>${checkinNumber(totalPlanned)} m</th><th>${checkinNumber(totalExecuted)} m</th><th>${totalPlanned ? `${checkinNumber(totalExecuted / totalPlanned * 100, 0)}%` : '—'}</th><th colspan="${checkinCanDeletePlanning() ? 5 : 4}"></th></tr></tfoot>
    </table></div>
    <footer class="checkin-report-actions">
      <span class="checkin-footer-summary"><strong class="checkin-footer-dh">${esc(report.dh || 'DH')}</strong> · Entradas registradas: ${checkinCount}/${report.activities.length} · saídas registradas: ${checkoutCount}/${report.activities.length}</span>
      <div>
        <button class="button button-outline compact" data-extra-button onclick="checkinOpenManualActivity('${esc(report.id)}',true)">Adicionar extra</button>
        <button class="button button-outline compact" onclick="checkinSaveDraft('${esc(report.id)}')">Salvar diário</button>
        <button class="button button-outline compact" onclick="checkinCopyWhatsApp('${esc(report.id)}','checkin')">Copiar check-in para WhatsApp</button>
        <button class="button button-outline compact" onclick="checkinCopyWhatsApp('${esc(report.id)}','checkout')">Copiar checkout para WhatsApp</button>
        ${checkinCanDeletePlanning() ? `<button class="button button-outline compact" onclick="checkinDeleteReport('${esc(report.id)}')">${report.activities.length ? 'Apagar planejamento / check-in / checkout' : 'Apagar diário vazio / check-in / checkout'}</button>` : ''}
      </div>
    </footer>
  </article>`;
}

function checkinHeaderInput(report, field, label, type = 'text') {
  const value = report[field] ?? (field === 'actualPtaCount' || field === 'forkliftCount' ? 0 : '');
  return `<label><span>${label}</span><input data-report-id="${esc(report.id)}" data-header-field="${field}" type="${type}" value="${esc(value)}" ${type === 'number' ? 'min="0" step="1"' : ''}></label>`;
}

function checkinActualCrewLabel(discipline) {
  const normalized = checkinNormalizeHeader(discipline);
  if (normalized.includes('hidraul')) return 'Efetivo real - Hidráulica';
  if (normalized.includes('isol')) return 'Efetivo real - Isolamento';
  if (normalized.includes('duto')) return 'Efetivo real - Dutos';
  if (normalized.includes('logist')) return 'Efetivo real - Logística';
  return 'Efetivo real da disciplina';
}

function checkinRenderActivityRow(report, activity, companies = checkinCompanies(), recurrenceIndex = null) {
  const planned = checkinParseNumber(activity.plannedMeters);
  const executed = checkinParseNumber(activity.executedMeters);
  const unit = activity.unit || 'm';
  const isExtra = checkinIsExtraActivity(activity);
  const isCarryover = checkinIsCarryoverActivity(activity);
  const mergedCarryMeters = checkinParseNumber(activity.carryoverAddedMeters);
  const hasMergedCarry = !isCarryover && mergedCarryMeters > 0;
  const basePlanned = checkinActivityOriginalPlannedMeters(activity);
  const percent = planned > 0 ? `${checkinNumber(executed / planned * 100, 0)}%` : executed ? '100%' : '—';
  const currentStatus = checkinResolveMigratedStatus(activity, activity.checkinAt, activity.checkoutAt);
  const isClosed = Boolean(activity.checkoutAt || currentStatus === 'Concluído');
  const isRunning = Boolean(activity.checkinAt && !isClosed);
  const isSuspended = currentStatus === 'Suspenso';
  const isPartial = currentStatus === 'Parcial';
  const actShift = checkinGetActivityShift(report, activity);
  const isNightShift = actShift === 'Noturno';
  const rowStateClass = `${isRunning ? 'is-running' : isClosed ? 'is-closed' : 'is-pending'} ${isSuspended ? 'is-suspended' : isPartial ? 'is-partial' : ''} ${isNightShift ? 'is-night-shift' : 'is-day-shift'} ${isExtra ? 'is-extra-task' : ''} ${isCarryover || hasMergedCarry ? 'is-carryover-task' : ''}`;
  const actDiscipline = checkinGetActivityDiscipline(report, activity);
  const rawTaskContractors = checkinUniqueContractors([activity.contractor]);
  const fallbackReportContractors = checkinUniqueContractors([report.contractor]);
  const taskContractor = rawTaskContractors[0] || (fallbackReportContractors.length === 1 ? fallbackReportContractors[0] : '');
  const disciplineOptions = checkinUniqueOptions([...CHECKIN_DISCIPLINES, actDiscipline].filter(Boolean));
  const checkinTimeVal = checkinTimeInputValue(activity.checkinAt);
  const checkoutTimeVal = checkinTimeInputValue(activity.checkoutAt);

  const timeSpanLabel = activity.checkinAt && activity.checkoutAt
    ? `${checkinFormatTime(activity.checkinAt)} → ${checkinFormatTime(activity.checkoutAt)}`
    : activity.checkinAt
      ? checkinFormatTime(activity.checkinAt)
      : activity.checkoutAt
        ? checkinFormatTime(activity.checkoutAt)
        : '';

  let statusPill = '';
  if (isSuspended) {
    statusPill = `<span class="checkin-status-pill suspended">⏸ Suspensa${timeSpanLabel ? ` (${timeSpanLabel})` : ''}</span>`;
  } else if (isClosed) {
    if (isPartial) {
      statusPill = `<span class="checkin-status-pill partial">◐ Parcial · Finalizada${timeSpanLabel ? ` (${timeSpanLabel})` : ''}</span>`;
    } else {
      statusPill = `<span class="checkin-status-pill closed">✓ Finalizada${timeSpanLabel ? ` (${timeSpanLabel})` : ''}</span>`;
    }
  } else if (isRunning) {
    if (isPartial) {
      statusPill = `<span class="checkin-status-pill partial"><span class="pulse-dot"></span> Parcial (${checkinFormatTime(activity.checkinAt)})</span>`;
    } else {
      statusPill = `<span class="checkin-status-pill running"><span class="pulse-dot"></span> Em andamento (${checkinFormatTime(activity.checkinAt)})</span>`;
    }
  } else if (isPartial) {
    statusPill = `<span class="checkin-status-pill partial">◐ Parcial</span>`;
  } else {
    statusPill = `<span class="checkin-status-pill pending">${isNightShift ? '🌙 Aguardando Noturno' : 'Não iniciada'}</span>`;
  }

  const extraPill = `<span class="checkin-extra-pill" data-extra-pill style="${isExtra ? '' : 'display:none'}">➕ Extra (não programada)</span>`;
  const carryFromLabel = activity.carryoverOriginDate && activity.carryoverFromDate && activity.carryoverOriginDate !== activity.carryoverFromDate
    ? `${checkinFormatDate(activity.carryoverOriginDate)} a ${checkinFormatDate(activity.carryoverFromDate)}`
    : checkinFormatDate(activity.carryoverFromDate || activity.carryoverOriginDate);
  const carryoverPill = isCarryover
    ? `<span class="checkin-carryover-pill" title="Saldo não cumprido puxado automaticamente de ${esc(carryFromLabel)}">↩️ Saldo de ${esc(carryFromLabel)}</span><button type="button" class="checkin-carryover-dismiss" onclick="checkinDismissCarryover('${esc(report.id)}','${esc(activity.id)}')" title="Excluir este saldo deste dia">✕ Remover saldo</button>`
    : hasMergedCarry
      ? `<span class="checkin-carryover-pill" title="Saldo de ${checkinNumber(mergedCarryMeters)} ${esc(unit)} puxado de ${esc(carryFromLabel)} e somado à programação de hoje (${checkinNumber(basePlanned)} ${esc(unit)})">↩️ +${checkinNumber(mergedCarryMeters)} ${esc(unit)} saldo de ${esc(carryFromLabel)} (prog. dia: ${checkinNumber(basePlanned)} ${esc(unit)})</span><button type="button" class="checkin-carryover-dismiss" onclick="checkinDismissCarryover('${esc(report.id)}','${esc(activity.id)}')" title="Remover apenas o saldo somado e manter a metragem original de hoje">✕ Remover saldo</button>`
      : '';

  const recKey = checkinActivityRecurrenceKey(report.dh, activity);
  const recInfo = recurrenceIndex && recKey ? recurrenceIndex.get(recKey) : null;
  const recExcess = recInfo && recInfo.plannedTotal > 0 && recInfo.executedTotal > recInfo.plannedTotal
    ? Math.round((recInfo.executedTotal - recInfo.plannedTotal) * 100) / 100
    : 0;
  const recBarClass = recExcess > 0 ? 'is-warn' : recInfo && recInfo.pct >= 100 ? '' : recInfo && recInfo.pct >= 50 ? 'is-warn' : 'is-low';
  const recurrenceBadge = recInfo && recInfo.daysCount > 1
    ? `<div class="checkin-recurrence-badge ${recExcess > 0 ? 'is-over' : ''}" title="Total acumulado desta atividade na semana (${checkinFormatDate(recInfo.weekStart)} a ${checkinFormatDate(recInfo.weekEnd)})">
        <div>📅 <strong>Semana (${recInfo.daysCount} dias):</strong> Prog. <strong>${checkinNumber(recInfo.plannedTotal)} ${esc(recInfo.unit)}</strong> · Inst. <strong>${checkinNumber(recInfo.executedTotal)} ${esc(recInfo.unit)}</strong> · ${recExcess > 0 ? `<strong style="color:#b91c1c;">⚠️ Excedeu +${checkinNumber(recExcess)} ${esc(recInfo.unit)} (conferir)</strong>` : `Falta <strong>${checkinNumber(recInfo.remainingTotal)} ${esc(recInfo.unit)}</strong>`} (${recInfo.pct}%)</div>
        <div class="checkin-mini-bar"><div class="checkin-mini-bar-fill ${recBarClass}" style="width:${Math.min(100, Math.max(0, recInfo.pct))}%"></div></div>
      </div>`
    : '';

  const subItems = Array.isArray(activity.subItems) ? activity.subItems : [];
  const subSummary = checkinSubItemsSummary(subItems);
  const subCollapsed = subItems.length ? checkinIsSubItemsCollapsed(report.id, activity.id, subItems.length) : false;
  const subPendingShort = subSummary && subSummary.pendingLabels.length
    ? ` · ${subSummary.pendingLabels.length} pendente${subSummary.pendingLabels.length > 1 ? 's' : ''}`
    : ' · Todas concluídas';
  const subPendingFull = subSummary && subSummary.pendingLabels.length
    ? ` · Falta: <strong>${esc(subSummary.pendingLabels.join(', '))}</strong>`
    : ' · <strong>Todas concluídas</strong>';
  const detectedTpl = !subItems.length ? checkinDetectSubItemTemplate(activity.activity) : null;
  const subItemsHtml = subItems.length && subSummary
    ? `<div class="checkin-subitems-box ${subCollapsed ? 'is-collapsed' : ''}" data-subitems-box="${esc(report.id)}|${esc(activity.id)}">
        <div class="checkin-subitems-head">
          <button type="button" class="checkin-subitems-summary-btn" onclick="checkinToggleSubItemsCollapse('${esc(report.id)}','${esc(activity.id)}',this)" title="${subCollapsed ? 'Expandir checklist' : 'Recolher checklist'}">
            <span>🔧 <strong>${subSummary.done}/${subSummary.total}</strong><span class="checkin-subitems-summary-short">${esc(subPendingShort)}</span><span class="checkin-subitems-summary-full">${subPendingFull}</span></span>
          </button>
          <div class="checkin-subitems-head-actions">
            <button type="button" class="checkin-subitem-toggle" onclick="checkinToggleSubItemsCollapse('${esc(report.id)}','${esc(activity.id)}',this)" title="${subCollapsed ? 'Expandir checklist' : 'Recolher checklist'}">${subCollapsed ? '▾ Expandir' : '▴ Recolher'}</button>
            <button type="button" class="checkin-subitem-add" onclick="checkinEditSubItems('${esc(report.id)}','${esc(activity.id)}')" title="Editar ou limpar checklist de máquinas/itens">Editar</button>
          </div>
        </div>
        <div class="checkin-subitems-list">
          ${subItems.map((si, idx) => `<button type="button" class="checkin-subitem-pill ${si.done ? 'is-done' : 'is-pending'}" onclick="checkinToggleSubItem('${esc(report.id)}','${esc(activity.id)}',${idx})">${si.done ? '✓' : '○'} ${esc(si.label)}</button>`).join('')}
        </div>
      </div>`
    : `<div class="checkin-subitems-actions">
        ${detectedTpl
      ? `<button type="button" class="checkin-subitem-add" onclick="checkinCreateSubItems('${esc(report.id)}','${esc(activity.id)}',${detectedTpl.count},'${esc(detectedTpl.prefix)}')">+ Checklist (${detectedTpl.count}x ${esc(detectedTpl.prefix)})</button>`
      : `<button type="button" class="checkin-subitem-add" onclick="checkinCreateSubItems('${esc(report.id)}','${esc(activity.id)}',0,'')">+ Checklist máquinas / itens</button>`}
      </div>`;

  const unitOptions = checkinUniqueOptions([...CHECKIN_UNITS, unit].filter(Boolean));

  const taskDhPill = `<span class="checkin-task-dh-pill">${esc(report.dh || 'DH')}</span>`;

  const taskLevel = activity.level
    || (typeof checkinMapDetectFloor === 'function' ? checkinMapDetectFloor(report, activity) : 'terreo');
  const locSelectOpts = typeof checkinMapBuildLocationSelectOptions === 'function'
    ? checkinMapBuildLocationSelectOptions(report.dh || '', taskLevel, activity.location || '')
    : `<option value="${esc(activity.location || '')}" selected>${esc(activity.location || 'Local / sala')}</option>`;
  const axisSelectOpts = typeof checkinMapBuildAxisSelectOptions === 'function'
    ? checkinMapBuildAxisSelectOptions(report.dh || '', activity.axis || '')
    : `<option value="${esc(activity.axis || '')}" selected>${esc(activity.axis || 'Eixo (opc.)')}</option>`;

  const isNotStarted = currentStatus === 'Não iniciado';
  const needsJustification = checkinActivityNeedsJustification(activity);
  const reportHasProgress = (report.activities || []).some(a => Boolean(a.checkinAt || a.checkoutAt || checkinParseNumber(a.executedMeters) > 0));
  const highlightJustification = needsJustification && (isClosed || isPartial || isSuspended || (isNotStarted && reportHasProgress && !isNightShift));
  const missingPlanned = planned <= 0 && (isExtra || isRunning || isClosed || executed > 0);
  const notesPlaceholder = isNotStarted
    ? 'Obrigatório no checkout: informe a justificativa/observação'
    : (needsJustification
      ? 'Obrigatório: escreva o motivo de não atingir o planejado'
      : (isExtra ? 'Observação / motivo da atividade extra (opcional)' : 'Observação'));

  return `<tr class="checkin-activity-row ${rowStateClass}" data-report-id="${esc(report.id)}" data-activity-id="${esc(activity.id)}">
    <td>${taskDhPill}${statusPill}${extraPill}${carryoverPill}<strong>${esc(activity.pstItem || (isExtra ? 'EXTRA' : '—'))}</strong><small>${esc(activity.scheduleId || (isExtra ? 'Atividade não programada' : 'Sem ID de cronograma'))}</small></td>
    <td>
      <div class="checkin-loc-stack">
        <div class="checkin-loc-top-row">
          <select class="checkin-inline-level" data-activity-field="level" title="Nível / Pavimento no mapa" onchange="if(typeof checkinMapOnInlineLevelChange==='function')checkinMapOnInlineLevelChange(this,'${esc(report.id)}','${esc(report.dh || '')}');else checkinAutoSaveReport('${esc(report.id)}')">
            <option value="terreo" ${taskLevel !== 'cobertura' ? 'selected' : ''}>🏢 Térreo</option>
            <option value="cobertura" ${taskLevel === 'cobertura' ? 'selected' : ''}>❄️ Cobertura</option>
          </select>
          <select class="checkin-inline-axis" data-activity-field="axis" data-prev-value="${esc(activity.axis || '')}" title="Eixo estrutural no mapa" onchange="if(typeof checkinMapOnAxisSelectChange==='function')checkinMapOnAxisSelectChange(this,'${esc(report.id)}');else checkinAutoSaveReport('${esc(report.id)}')">${axisSelectOpts}</select>
        </div>
        <select class="checkin-inline-location-select" data-activity-field="location" data-prev-value="${esc(activity.location || '')}" title="Subárea / Local do projeto" onchange="if(typeof checkinMapOnLocationSelectChange==='function')checkinMapOnLocationSelectChange(this,'${esc(report.id)}');else checkinAutoSaveReport('${esc(report.id)}')">${locSelectOpts}</select>
      </div>
      <textarea class="checkin-inline-textarea" rows="2" data-activity-field="activity" placeholder="Descrição da atividade" oninput="checkinResizeNote(this)" onchange="checkinAutoSaveReport('${esc(report.id)}')">${esc(activity.activity || '')}</textarea>
      <div class="checkin-task-inline-meta">
        <select class="checkin-discipline-select" data-activity-field="discipline" onchange="checkinOnTaskDisciplineChange(this, '${esc(report.id)}')">${checkinSelectOptions(disciplineOptions, actDiscipline, 'Disciplina')}</select>
        <select class="checkin-shift-select ${isNightShift ? 'is-night' : 'is-day'}" data-activity-field="shift" onchange="checkinOnTaskShiftChange(this, '${esc(report.id)}')" title="Turno da tarefa (Diurno ou Noturno)">
          <option value="Diurno" ${!isNightShift ? 'selected' : ''}>☀️ Diurno</option>
          <option value="Noturno" ${isNightShift ? 'selected' : ''}>🌙 Noturno</option>
        </select>
      </div>
      ${subItemsHtml}
      ${recurrenceBadge}
    </td>
    <td><select class="checkin-unit-select" data-activity-field="unit" onchange="checkinAutoSaveReport('${esc(report.id)}').then(() => checkinRefreshDailyDom())">${unitOptions.map(u => `<option value="${esc(u)}" ${unit === u ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select></td>
    <td><div class="checkin-planned-wrap"><input class="checkin-number-input ${missingPlanned ? 'checkin-problem-needed' : ''}" type="number" min="${isExtra ? '0.1' : '0'}" step="0.1" data-activity-field="plannedMeters" value="${esc(planned)}" oninput="checkinUpdatePercent(this)" onchange="checkinOnPlannedChange(this, '${esc(report.id)}', '${esc(activity.id)}')"> <span>${esc(unit)}</span></div></td>
    <td><input class="checkin-number-input" type="number" min="0" step="0.1" data-activity-field="executedMeters" value="${esc(executed)}" oninput="checkinUpdatePercent(this)" onchange="checkinOnExecutedChange(this, '${esc(report.id)}', '${esc(activity.id)}')"></td>
    <td class="checkin-percent-cell">${percent}</td>
    <td><select data-activity-field="status" onchange="checkinOnTaskStatusChange(this, '${esc(report.id)}', '${esc(activity.id)}')">${CHECKIN_STATUS.map(status => `<option ${currentStatus === status ? 'selected' : ''}>${status}</option>`).join('')}</select></td>
    <td><select class="${highlightJustification && !activity.problemCode ? 'checkin-problem-needed' : ''}" data-activity-field="problemCode" onchange="checkinToggleOther(this); checkinAutoSaveReport('${esc(report.id)}')"><option value="">—</option>${CHECKIN_PROBLEMS.map(([code, label]) => `<option value="${code}" ${activity.problemCode === code ? 'selected' : ''}>${code} - ${label}</option>`).join('')}</select><input class="checkin-problem-other ${activity.problemCode === 'OUTRO' && !String(activity.problemOther || '').trim() ? 'checkin-problem-needed' : ''}" data-activity-field="problemOther" placeholder="Descreva outro motivo" value="${esc(activity.problemOther || '')}" style="${activity.problemCode === 'OUTRO' ? '' : 'display:none'}" oninput="if(this.value.trim())this.classList.remove('checkin-problem-needed')" onchange="checkinAutoSaveReport('${esc(report.id)}')"></td>
    <td><textarea class="checkin-note-input ${highlightJustification && !String(activity.notes || '').trim() ? 'checkin-problem-needed' : ''}" data-activity-field="notes" rows="2" oninput="checkinResizeNote(this)" onchange="checkinAutoSaveReport('${esc(report.id)}')" placeholder="${esc(notesPlaceholder)}" maxlength="500">${esc(activity.notes || '')}</textarea></td>
    <td class="checkin-task-actions">
      <label class="checkin-task-field-label"><span>Empresa</span><select data-activity-field="contractor" onchange="checkinUpdateCardTotals(this); checkinAutoSaveReport('${esc(report.id)}')">${checkinSelectOptions(companies, taskContractor, 'Selecione a empresa')}</select></label>
      <label class="checkin-task-field-label"><span data-crew-label>${esc(checkinActualCrewLabel(actDiscipline || report.discipline))}</span><input type="number" min="0" step="1" data-activity-field="actualCrew" value="${activity.actualCrew ?? ''}" placeholder="Pessoas" style="${isSuspended ? 'border-color:#dc2626;' : isRunning ? 'border-color:#16a34a;' : ''}" oninput="checkinUpdateCardTotals(this)" onchange="checkinAutoSaveReport('${esc(report.id)}')"></label>
      <div class="checkin-task-equip-grid">
        <label class="checkin-task-field-label"><span>Qtd PTA</span><input type="number" min="0" step="1" data-activity-field="ptaCount" value="${activity.ptaCount ?? ''}" placeholder="0" oninput="checkinUpdateCardTotals(this)" onchange="checkinAutoSaveReport('${esc(report.id)}')"></label>
        <label class="checkin-task-field-label"><span>Empilhadeira</span><input type="number" min="0" step="1" data-activity-field="forkliftCount" value="${activity.forkliftCount ?? ''}" placeholder="0" oninput="checkinUpdateCardTotals(this)" onchange="checkinAutoSaveReport('${esc(report.id)}')"></label>
      </div>
      <div class="checkin-task-time-grid">
        <label class="checkin-task-field-label"><span>Início</span><input type="time" data-activity-field="checkinTime" value="${esc(checkinTimeVal)}"></label>
        <label class="checkin-task-field-label"><span>Término</span><input type="time" data-activity-field="checkoutTime" value="${esc(checkoutTimeVal)}"></label>
      </div>
      ${isRunning ? `
        ${isSuspended
        ? `<div class="checkin-time-box suspended"><strong>⏸ Suspensa · Entrada: ${checkinFormatTime(activity.checkinAt)}</strong><small>Atividade suspensa — ajuste os horários acima ou altere o status para retomar</small></div>`
        : `<div class="checkin-time-box running"><strong>● Entrada: ${checkinFormatTime(activity.checkinAt)}</strong><small>Check-in ativo — ajuste os horários acima e clique nos botões abaixo para salvar</small></div>`}
        <button class="button ${isSuspended ? 'button-outline' : 'button-green'} compact" onclick="checkinRegister('${esc(report.id)}','checkout','${esc(activity.id)}')">Registrar saída</button>
        <button class="button button-outline compact" onclick="checkinRegister('${esc(report.id)}','checkin','${esc(activity.id)}')">Salvar / atualizar entrada</button>
      ` : isClosed ? `
        ${isSuspended
        ? `<div class="checkin-time-box suspended"><strong>⏸ Suspensa</strong><small>${activity.checkinAt && activity.checkoutAt ? `${checkinFormatTime(activity.checkinAt)} às ${checkinFormatTime(activity.checkoutAt)}` : timeSpanLabel || 'Suspensa'}</small></div>`
        : `<div class="checkin-time-box closed"><strong>✓ Finalizada</strong><small>${activity.checkinAt && activity.checkoutAt ? `${checkinFormatTime(activity.checkinAt)} às ${checkinFormatTime(activity.checkoutAt)}` : timeSpanLabel || 'Concluída'}</small></div>`}
        <button class="button button-outline compact" onclick="checkinRegister('${esc(report.id)}','checkout','${esc(activity.id)}')">Salvar / atualizar saída</button>
        <button class="button button-outline compact" onclick="checkinRegister('${esc(report.id)}','checkin','${esc(activity.id)}')">Salvar / atualizar entrada</button>
        <button class="button button-outline compact" onclick="checkinReopenTask('${esc(report.id)}','${esc(activity.id)}')">Reabrir tarefa</button>
      ` : `
        <small>Defina o horário ou clique para abrir</small>
        <button class="button button-green compact" onclick="checkinRegister('${esc(report.id)}','checkin','${esc(activity.id)}')">Registrar entrada</button>
        <button class="button button-outline compact" disabled>Registrar saída</button>
      `}
    </td>
    ${checkinCanDeletePlanning() ? `<td><button class="button button-outline compact" onclick="checkinDeleteActivity('${esc(report.id)}','${esc(activity.id)}')">Excluir</button></td>` : ''}
  </tr>`;
}

function checkinResizeNote(textarea) {
  textarea.style.height = 'auto';
  textarea.style.height = `${Math.max(textarea.scrollHeight, 52)}px`;
  if (textarea.value.trim()) textarea.classList.remove('checkin-problem-needed');
}


function checkinUpdatePercent(input) {
  const row = input.closest('tr');
  if (!row) return;
  const report = checkinGetReport(row.dataset.reportId);
  const activity = report?.activities.find(item => item.id === row.dataset.activityId);
  if (!activity) return;
  const plannedInput = row.querySelector('[data-activity-field="plannedMeters"]');
  const executedInput = row.querySelector('[data-activity-field="executedMeters"]');
  const planned = plannedInput ? checkinParseNumber(plannedInput.value) : checkinParseNumber(activity.plannedMeters);
  const executed = executedInput ? checkinParseNumber(executedInput.value) : checkinParseNumber(activity.executedMeters);
  if (plannedInput && (checkinIsExtraActivity(activity) || activity.checkinAt || activity.checkoutAt || executed > 0)) {
    plannedInput.classList.toggle('checkin-problem-needed', planned <= 0);
  }
  const cell = row.querySelector('.checkin-percent-cell');
  if (cell) cell.textContent = planned > 0 ? `${checkinNumber(executed / planned * 100, 0)}%` : executed ? '100%' : '—';
  const statusSelect = row.querySelector('select[data-activity-field="status"]');
  if (statusSelect && statusSelect.value !== 'Suspenso') {
    if (planned > 0 && executed >= planned) {
      statusSelect.value = 'Concluído';
    } else if (planned > 0 && executed < planned && (executed > 0 || activity.checkoutAt || statusSelect.value === 'Concluído')) {
      statusSelect.value = 'Parcial';
    }
  }
}

function checkinToggleOther(select) {
  if (select.value) select.classList.remove('checkin-problem-needed');
  const input = select.closest('td')?.querySelector('.checkin-problem-other');
  if (input) input.style.display = select.value === 'OUTRO' ? '' : 'none';
}

function checkinToggleExtraReason(select) {
  const row = select.closest('tr');
  const input = row?.querySelector('[data-activity-field="notes"]');
  const extraCheckbox = row?.querySelector('[data-activity-field="isExtra"]');
  const isExtra = Boolean(extraCheckbox?.checked);
  if (input) {
    input.required = false;
    input.placeholder = isExtra ? 'Observação / motivo da atividade extra (opcional)' : 'Observação';
  }
}

async function checkinOnTaskExtraChange(checkbox, reportId) {
  const isExtra = Boolean(checkbox.checked);
  const label = checkbox.closest('.checkin-extra-toggle');
  if (label) label.classList.toggle('is-extra', isExtra);
  const row = checkbox.closest('tr');
  if (row) {
    row.classList.toggle('is-extra-task', isExtra);
    const pill = row.querySelector('[data-extra-pill]');
    if (pill) pill.style.display = isExtra ? '' : 'none';
    const notesInput = row.querySelector('[data-activity-field="notes"]');
    if (notesInput) {
      notesInput.placeholder = isExtra ? 'Observação / motivo da atividade extra (opcional)' : 'Observação';
    }
  }
  await checkinAutoSaveReport(reportId);
}

function checkinCaptureReport(reportId) {
  const report = checkinGetReport(reportId);
  const card = document.querySelector(`[data-report-card="${CSS.escape(reportId)}"]`);
  if (!report || !card) return report;
  const next = structuredClone(report);
  card.querySelectorAll('[data-header-field]').forEach(input => {
    const field = input.dataset.headerField;
    next[field] = input.type === 'number' ? Number(input.value || 0) : input.value.trim();
  });
  card.querySelectorAll('[data-activity-id]').forEach(row => {
    const activity = next.activities.find(item => item.id === row.dataset.activityId);
    if (!activity) return;
    row.querySelectorAll('[data-activity-field]').forEach(input => {
      const field = input.dataset.activityField;
      if (field === 'checkinTime' || field === 'checkoutTime') {
        // Horários só são aplicados ao clicar nos botões de Registrar/Salvar entrada ou saída
        return;
      } else if (field === 'isExtra') {
        activity.isExtra = Boolean(input.checked);
      } else if (field === 'plannedMeters') {
        const nextPlanned = checkinParseNumber(input.value);
        activity.plannedMeters = nextPlanned;
        const carried = checkinParseNumber(activity.carryoverAddedMeters);
        if (carried > 0 && !checkinIsCarryoverActivity(activity)) {
          activity.basePlannedMeters = Math.max(0, Math.round((nextPlanned - carried) * 100) / 100);
        }
      } else if (field === 'executedMeters') {
        activity.executedMeters = checkinParseNumber(input.value);
      } else if (field === 'actualCrew' || field === 'ptaCount' || field === 'forkliftCount') {
        activity[field] = input.value === '' ? null : checkinParseNumber(input.value);
      } else {
        activity[field] = typeof input.value === 'string' ? input.value.trim() : input.value;
      }
    });
    if (activity.contractor && !next.contractor) {
      next.contractor = activity.contractor;
    }
  });
  next.actualCrew = checkinActualCrewTotal(next);
  next.actualPtaCount = checkinActualPtaTotal(next);
  next.forkliftCount = checkinActualForkliftTotal(next);
  const taskCompanies = checkinUniqueContractors([
    ...(next.activities || []).map(a => a.contractor),
    next.contractor
  ]);
  next.contractor = taskCompanies.join(', ');
  const checkedIn = next.activities.filter(item => item.checkinAt);
  const checkedOut = next.activities.filter(item => item.checkoutAt);
  next.checkinAt = checkedIn.map(item => item.checkinAt).sort()[0] || '';
  next.checkoutAt = next.activities.length && checkedOut.length === next.activities.length
    ? checkedOut.map(item => item.checkoutAt).sort().at(-1) : '';
  next.status = next.checkoutAt ? 'fechado' : next.checkinAt ? 'iniciado' : 'planejado';
  return next;
}

async function checkinAutoSaveReport(reportId) {
  const report = checkinCaptureReport(reportId);
  if (!report) return;
  const carryResult = checkinSyncCarryoverForReport(report);
  await checkinPersistWithCarryover(report, carryResult, { silent: true });
}

async function checkinOnReportResponsibleChange(selectEl, reportId) {
  const report = checkinCaptureReport(reportId);
  if (!report) return;
  let chosen = String(selectEl?.value || '').trim();
  if (chosen === '__custom__') {
    const typed = prompt('Digite o nome do responsável HC:');
    if (typed === null) {
      if (!checkinRefreshDailyDom()) renderCheckIn();
      return;
    }
    chosen = String(typed || '').trim();
    if (!chosen || checkinIsGenericEngineerName(chosen)) {
      toast('Informe um nome válido para o responsável.');
      if (!checkinRefreshDailyDom()) renderCheckIn();
      return;
    }
  }
  const previousEngineer = report.engineer;
  const finalName = chosen ? checkinResolveCanonicalEngineer(chosen) : 'Responsável a definir';
  report.engineer = finalName;
  report.hcEngineer = finalName;
  const carryResult = checkinSyncCarryoverForReport(report);
  await checkinPersistWithCarryover(report, carryResult, { silent: true });
  if (checkinEngineerFilter && checkinEngineerMatchesFilter(previousEngineer, checkinEngineerFilter)) {
    checkinEngineerFilter = finalName;
  }
  if (!checkinIsGenericEngineerName(finalName)) {
    toast(`Responsável atualizado para ${finalName}.`);
  }
  renderCheckIn();
}

function checkinRefreshDailyDom() {
  const resultsEl = document.getElementById('checkinDailyResults');
  if (resultsEl && checkinActiveTab === 'diario') {
    const { visibleReports, companies, totalPlanned, totalExecuted, totalRemaining, openReports, recurrenceIndex, weekSummary } = checkinComputeDailyView();
    resultsEl.innerHTML = checkinRenderDailyResults(visibleReports, companies, totalPlanned, totalExecuted, openReports, totalRemaining, recurrenceIndex, weekSummary);
    resultsEl.querySelectorAll('.checkin-note-input, .checkin-inline-textarea').forEach(checkinResizeNote);
    if (typeof hydrateIcons === 'function') hydrateIcons();
    return true;
  }
  return false;
}

async function checkinOnPlannedChange(input, reportId, activityId) {
  const report = checkinCaptureReport(reportId);
  if (!report) return;
  const activity = report.activities.find(item => item.id === activityId);
  if (!activity) return;

  activity.carryoverDismissed = false;
  const planned = checkinParseNumber(activity.plannedMeters);
  const executed = checkinParseNumber(activity.executedMeters);
  const now = new Date().toISOString();

  if (planned > 0 && executed < planned && (executed > 0 || activity.checkoutAt || activity.status === 'Concluído')) {
    if (activity.status !== 'Suspenso') {
      activity.status = 'Parcial';
    }
  } else if (planned > 0 && executed >= planned) {
    if (!activity.status || ['Não iniciado', 'Iniciado', 'Parcial'].includes(activity.status)) {
      activity.status = 'Concluído';
      if (activity.checkinAt && !activity.checkoutAt) {
        activity.checkoutAt = now;
      }
    }
  }

  const checkedIn = report.activities.filter(item => item.checkinAt);
  const checkedOut = report.activities.filter(item => item.checkoutAt);
  report.checkinAt = checkedIn.map(item => item.checkinAt).sort()[0] || '';
  report.checkoutAt = report.activities.length && checkedOut.length === report.activities.length
    ? checkedOut.map(item => item.checkoutAt).sort().at(-1) : '';
  report.status = report.checkoutAt ? 'fechado' : report.checkinAt ? 'iniciado' : 'planejado';

  const carryResult = checkinSyncCarryoverForReport(report);
  await checkinPersistWithCarryover(report, carryResult, { silent: true });

  if (carryResult) {
    const remaining = checkinActivityRemainingMeters(activity);
    if (remaining > 0 && (carryResult.addedCount > 0 || carryResult.updatedCount > 0)) {
      toast(`Planejado atualizado e saldo restante (${checkinNumber(remaining)} ${activity.unit || 'm'}) sincronizado para ${checkinFormatDate(carryResult.nextDate)}.`);
    } else if (carryResult.deletedReportId || carryResult.removedCount > 0) {
      toast(`Planejado atualizado e saldo pendente de ${checkinFormatDate(carryResult.nextDate)} removido automaticamente.`);
    }
  }
  if (!checkinRefreshDailyDom()) renderCheckIn();
}

async function checkinOnExecutedChange(input, reportId, activityId) {
  const report = checkinCaptureReport(reportId);
  if (!report) return;
  const activity = report.activities.find(item => item.id === activityId);
  if (!activity) return;

  // Ao alterar a metragem executada, reabilita o cálculo dinâmico de saldo
  activity.carryoverDismissed = false;
  const planned = checkinParseNumber(activity.plannedMeters);
  const executed = checkinParseNumber(activity.executedMeters);
  const now = new Date().toISOString();

  if (planned > 0 && executed < planned && (executed > 0 || activity.checkoutAt || activity.status === 'Concluído')) {
    if (activity.status !== 'Suspenso') {
      activity.status = 'Parcial';
    }
  } else if (planned > 0 && executed >= planned) {
    if (!activity.status || ['Não iniciado', 'Iniciado', 'Parcial'].includes(activity.status)) {
      activity.status = 'Concluído';
      if (activity.checkinAt && !activity.checkoutAt) {
        activity.checkoutAt = now;
      }
    }
  }

  const checkedIn = report.activities.filter(item => item.checkinAt);
  const checkedOut = report.activities.filter(item => item.checkoutAt);
  report.checkinAt = checkedIn.map(item => item.checkinAt).sort()[0] || '';
  report.checkoutAt = report.activities.length && checkedOut.length === report.activities.length
    ? checkedOut.map(item => item.checkoutAt).sort().at(-1) : '';
  report.status = report.checkoutAt ? 'fechado' : report.checkinAt ? 'iniciado' : 'planejado';

  const carryResult = checkinSyncCarryoverForReport(report);
  await checkinPersistWithCarryover(report, carryResult, { silent: true });

  // Verifica se o acumulado semanal desta atividade ultrapassou o total programado
  const recIdx = checkinBuildWeeklyRecurrenceIndex(report.workDate);
  const recKey = checkinActivityRecurrenceKey(report.dh, activity);
  const recInfo = recKey ? recIdx.get(recKey) : null;
  if (recInfo && recInfo.plannedTotal > 0 && recInfo.executedTotal > recInfo.plannedTotal) {
    const excess = Math.round((recInfo.executedTotal - recInfo.plannedTotal) * 100) / 100;
    toast(`⚠️ Atenção: o acumulado semanal desta tarefa (${checkinNumber(recInfo.executedTotal)} ${recInfo.unit}) ultrapassou o programado (${checkinNumber(recInfo.plannedTotal)} ${recInfo.unit}) em +${checkinNumber(excess)} ${recInfo.unit}. Confira se não foi lançado acumulado.`, true);
  } else if (carryResult) {
    const remaining = checkinActivityRemainingMeters(activity);
    if (remaining > 0 && (carryResult.addedCount > 0 || carryResult.updatedCount > 0)) {
      toast(`Saldo restante (${checkinNumber(remaining)} ${activity.unit || 'm'}) atualizado para ${checkinFormatDate(carryResult.nextDate)}.`);
    } else if (carryResult.deletedReportId || carryResult.removedCount > 0) {
      toast(`Saldo pendente de ${checkinFormatDate(carryResult.nextDate)} removido automaticamente.`);
    }
  }
  if (!checkinRefreshDailyDom()) renderCheckIn();
}

function checkinIsSubItemsCollapsed(reportId, activityId, count = 0) {
  const key = `${reportId}|${activityId}`;
  if (checkinSubItemsCollapsed.has(key)) {
    return checkinSubItemsCollapsed.get(key);
  }
  return count > 6;
}

function checkinToggleSubItemsCollapse(reportId, activityId, triggerEl) {
  const key = `${reportId}|${activityId}`;
  const box = triggerEl?.closest?.('.checkin-subitems-box')
    || document.querySelector(`[data-subitems-box="${CSS.escape(key)}"]`);
  const nextCollapsed = box
    ? !box.classList.contains('is-collapsed')
    : !checkinSubItemsCollapsed.get(key);
  checkinSubItemsCollapsed.set(key, nextCollapsed);
  if (box) {
    box.classList.toggle('is-collapsed', nextCollapsed);
    const toggleBtn = box.querySelector('.checkin-subitem-toggle');
    if (toggleBtn) {
      toggleBtn.textContent = nextCollapsed ? '▾ Expandir' : '▴ Recolher';
      toggleBtn.title = nextCollapsed ? 'Expandir checklist' : 'Recolher checklist';
    }
    const summaryBtn = box.querySelector('.checkin-subitems-summary-btn');
    if (summaryBtn) {
      summaryBtn.title = nextCollapsed ? 'Expandir checklist' : 'Recolher checklist';
    }
  }
}

async function checkinCreateSubItems(reportId, activityId, presetCount = 0, presetPrefix = '') {
  const report = checkinCaptureReport(reportId) || checkinGetReport(reportId);
  if (!report) return;
  const activity = (report.activities || []).find(item => item.id === activityId);
  if (!activity) return;

  let count = Number(presetCount) || 0;
  let prefix = String(presetPrefix || '').trim();
  if (count < 1) {
    const rawCount = prompt('Quantas máquinas / pontos / itens existem nesta tarefa? (ex.: 3)', '3');
    if (rawCount === null) return;
    count = Math.min(20, Math.max(1, parseInt(rawCount, 10) || 0));
    if (!count) return;
    const rawPrefix = prompt('Nome do item / máquina? (ex.: CRAH, Máquina, Peça)', 'CRAH');
    if (rawPrefix === null) return;
    prefix = String(rawPrefix || 'Item').trim() || 'Item';
  }

  activity.subItems = Array.from({ length: count }, (_, i) => ({
    label: `${prefix} ${i + 1}`,
    done: false
  }));
  checkinSubItemsCollapsed.set(`${reportId}|${activityId}`, false);
  await checkinPersistReports(report, { silent: true });
  toast(`Checklist com ${count}x ${prefix} criado na tarefa.`);
  if (!checkinRefreshDailyDom()) renderCheckIn();
}

async function checkinEditSubItems(reportId, activityId) {
  const report = checkinCaptureReport(reportId) || checkinGetReport(reportId);
  if (!report) return;
  const activity = (report.activities || []).find(item => item.id === activityId);
  if (!activity) return;

  const currentLabels = (Array.isArray(activity.subItems) ? activity.subItems : []).map(i => i.label).join(', ');
  const edited = prompt('Edite os itens separados por vírgula (deixe vazio para remover o checklist):', currentLabels);
  if (edited === null) return;
  const parts = edited.split(',').map(s => s.trim()).filter(Boolean);
  if (!parts.length) {
    delete activity.subItems;
    checkinSubItemsCollapsed.delete(`${reportId}|${activityId}`);
  } else {
    const prevDone = new Map((activity.subItems || []).map(i => [checkinNormalizeHeader(i.label), Boolean(i.done)]));
    activity.subItems = parts.map(label => ({
      label,
      done: prevDone.get(checkinNormalizeHeader(label)) || false
    }));
  }
  await checkinPersistReports(report, { silent: true });
  if (!checkinRefreshDailyDom()) renderCheckIn();
}

async function checkinToggleSubItem(reportId, activityId, index) {
  const report = checkinCaptureReport(reportId) || checkinGetReport(reportId);
  if (!report) return;
  const activity = (report.activities || []).find(item => item.id === activityId);
  if (!activity || !Array.isArray(activity.subItems) || !activity.subItems[index]) return;

  activity.subItems[index].done = !activity.subItems[index].done;
  const summary = checkinSubItemsSummary(activity.subItems);
  // Se a unidade for "un", sincroniza automaticamente executado/planejado com o checklist
  if (activity.unit === 'un') {
    if (!checkinParseNumber(activity.plannedMeters)) {
      activity.plannedMeters = summary.total;
    }
    activity.executedMeters = summary.done;
    if (summary.done === summary.total) {
      activity.status = 'Concluído';
    } else if (summary.done > 0) {
      activity.status = 'Parcial';
    }
  }
  const carryResult = checkinSyncCarryoverForReport(report);
  await checkinPersistWithCarryover(report, carryResult, { silent: true });
  if (!checkinRefreshDailyDom()) renderCheckIn();
}

function checkinJumpToDay(workDate, dh = '', area = '') {
  if (!workDate) return;
  checkinSelectedDate = workDate;
  if (dh) checkinDhFilter = dh;
  if (area && /^CAG\s+/i.test(area)) checkinAreaFilter = area;
  else checkinAreaFilter = '';
  checkinActiveTab = 'diario';
  renderCheckIn();
}

async function checkinOnTaskStatusChange(select, reportId, activityId) {
  const report = checkinCaptureReport(reportId);
  if (!report) return;
  const activity = report.activities.find(item => item.id === activityId);
  if (!activity) return;

  const newStatus = String(select.value || '').trim();
  const prevStatus = checkinResolveMigratedStatus(activity, activity.checkinAt, activity.checkoutAt);
  const row = select.closest('tr');

  if (newStatus === 'Concluído' && checkinParseNumber(activity.plannedMeters) <= 0) {
    select.value = prevStatus;
    const plannedInput = row?.querySelector('input[data-activity-field="plannedMeters"]');
    if (plannedInput) {
      plannedInput.classList.add('checkin-problem-needed');
      plannedInput.focus();
    }
    return toast(checkinIsExtraActivity(activity)
      ? 'Informe o previsto (> 0) na atividade extra antes de concluir.'
      : 'Informe o previsto do dia (> 0) antes de concluir a tarefa.', true);
  }

  activity.status = newStatus;

  const checkinTimeInput = row?.querySelector('input[data-activity-field="checkinTime"]');
  const checkoutTimeInput = row?.querySelector('input[data-activity-field="checkoutTime"]');
  const typedCheckinTime = checkinTimeInput ? String(checkinTimeInput.value || '').trim() : '';
  const typedCheckoutTime = checkoutTimeInput ? String(checkoutTimeInput.value || '').trim() : '';
  const now = new Date().toISOString();

  if (newStatus === 'Concluído') {
    const planned = checkinParseNumber(activity.plannedMeters);
    const executed = checkinParseNumber(activity.executedMeters);
    if (planned > 0 && executed < planned) {
      activity.executedMeters = planned;
    }
    activity.carryoverDismissed = false;
    if (!activity.checkinAt) {
      activity.checkinAt = typedCheckinTime ? checkinIsoFromTimeInput(report.workDate, typedCheckinTime, now) : now;
    }
    if (!activity.checkoutAt) {
      activity.checkoutAt = typedCheckoutTime ? checkinIsoFromTimeInput(report.workDate, typedCheckoutTime, now) : now;
    }
  } else if (newStatus === 'Iniciado') {
    activity.checkoutAt = '';
    if (!activity.checkinAt) {
      activity.checkinAt = typedCheckinTime ? checkinIsoFromTimeInput(report.workDate, typedCheckinTime, now) : now;
    }
  } else if (newStatus === 'Não iniciado') {
    activity.checkinAt = '';
    activity.checkoutAt = '';
  } else if (newStatus === 'Parcial' || newStatus === 'Suspenso') {
    activity.carryoverDismissed = false;
  }

  const checkedIn = report.activities.filter(item => item.checkinAt);
  const checkedOut = report.activities.filter(item => item.checkoutAt);
  report.checkinAt = checkedIn.map(item => item.checkinAt).sort()[0] || '';
  report.checkoutAt = report.activities.length && checkedOut.length === report.activities.length
    ? checkedOut.map(item => item.checkoutAt).sort().at(-1) : '';
  report.status = report.checkoutAt ? 'fechado' : report.checkinAt ? 'iniciado' : 'planejado';

  const carryResult = checkinSyncCarryoverForReport(report);
  await checkinPersistWithCarryover(report, carryResult, { silent: true });

  if (newStatus === 'Concluído') {
    toast(carryResult?.deletedReportId || carryResult?.removedCount > 0
      ? `Atividade concluída e saldo de ${checkinFormatDate(carryResult.nextDate)} removido automaticamente.`
      : 'Atividade marcada como Concluída e finalizada.');
  } else if (carryResult && (carryResult.addedCount > 0 || carryResult.updatedCount > 0)) {
    const remaining = checkinActivityRemainingMeters(activity);
    if (remaining > 0) {
      toast(`Saldo restante (${checkinNumber(remaining)} ${activity.unit || 'm'}) puxado para ${checkinFormatDate(carryResult.nextDate)}.`);
    }
  }
  if (!checkinRefreshDailyDom()) renderCheckIn();
}

async function checkinDismissCarryover(reportId, activityId) {
  const report = checkinCaptureReport(reportId) || checkinGetReport(reportId);
  if (!report) return;
  const activity = (report.activities || []).find(item => item.id === activityId);
  if (!activity) return;

  const isStandaloneCarry = checkinIsCarryoverActivity(activity);
  const hasMergedCarry = !isStandaloneCarry && checkinParseNumber(activity.carryoverAddedMeters) > 0;
  if (!isStandaloneCarry && !hasMergedCarry) return;

  const confirmMsg = isStandaloneCarry
    ? `Remover o saldo "${activity.activity || activity.pstItem || 'atividade'}" deste dia (${checkinFormatDate(report.workDate)})?`
    : `Remover o saldo somado (+${checkinNumber(activity.carryoverAddedMeters)} ${activity.unit || 'm'}) e manter apenas a programação original deste dia (${checkinNumber(checkinActivityOriginalPlannedMeters(activity))} ${activity.unit || 'm'})?`;
  if (!confirm(confirmMsg)) return;

  // Marca nas origens anteriores para o saldo não voltar automaticamente (a menos que editem o dia anterior novamente)
  const dismissedSourceReports = checkinMarkCarryoverDismissedInSources(report, activity);

  if (isStandaloneCarry) {
    report.activities = report.activities.filter(item => item.id !== activityId);
    if (!report.activities.length) {
      await checkinDeleteReportById(report.id);
      if (dismissedSourceReports.length) {
        await checkinPersistReports(dismissedSourceReports, { silent: true });
      }
      toast('Saldo removido e diário vazio excluído.');
      if (!checkinRefreshDailyDom()) renderCheckIn();
      return;
    }
  } else {
    const basePlanned = checkinActivityOriginalPlannedMeters(activity);
    activity.plannedMeters = basePlanned;
    delete activity.basePlannedMeters;
    delete activity.carryoverAddedMeters;
    delete activity.carryoverMergedFromId;
    delete activity.carryoverSourceIds;
    delete activity.carryoverSourceDates;
    delete activity.carryoverFromDate;
    delete activity.carryoverOriginDate;
  }

  const checkedIn = report.activities.filter(item => item.checkinAt);
  const checkedOut = report.activities.filter(item => item.checkoutAt);
  report.checkinAt = checkedIn.map(item => item.checkinAt).sort()[0] || '';
  report.checkoutAt = report.activities.length && checkedOut.length === report.activities.length
    ? checkedOut.map(item => item.checkoutAt).sort().at(-1) : '';
  report.status = report.checkoutAt ? 'fechado' : report.checkinAt ? 'iniciado' : 'planejado';

  const toSave = dismissedSourceReports.length ? [report, ...dismissedSourceReports] : report;
  await checkinPersistReports(toSave, { silent: true });
  toast(isStandaloneCarry ? 'Saldo removido deste dia.' : 'Saldo somado removido; programação original mantida.');
  if (!checkinRefreshDailyDom()) renderCheckIn();
}

async function checkinOnTaskDisciplineChange(select, reportId) {
  const row = select.closest('tr');
  const crewLabel = row?.querySelector('[data-crew-label]');
  if (crewLabel) crewLabel.textContent = checkinActualCrewLabel(select.value);
  await checkinAutoSaveReport(reportId);
  if (checkinDisciplineFilter) {
    checkinSetDailyFilter('discipline', checkinDisciplineFilter);
  }
}

async function checkinOnTaskShiftChange(select, reportId) {
  const isNight = select.value === 'Noturno';
  select.classList.toggle('is-night', isNight);
  select.classList.toggle('is-day', !isNight);
  const row = select.closest('tr');
  if (row) {
    row.classList.toggle('is-night-shift', isNight);
    row.classList.toggle('is-day-shift', !isNight);
    const pendingPill = row.querySelector('.checkin-status-pill.pending');
    if (pendingPill) {
      pendingPill.textContent = isNight ? '🌙 Aguardando Noturno' : 'Não iniciada';
    }
  }
  await checkinAutoSaveReport(reportId);
  if (checkinShiftFilter) {
    checkinSetDailyFilter('shift', checkinShiftFilter);
  }
}

async function checkinUpdateTaskTime(reportId, activityId, which, timeValue) {
  const report = checkinCaptureReport(reportId);
  if (!report) return;
  const activity = report.activities.find(item => item.id === activityId);
  if (!activity) return;
  if (which === 'checkin') {
    activity.checkinAt = timeValue ? checkinIsoFromTimeInput(report.workDate, timeValue, activity.checkinAt) : '';
    if (activity.checkinAt && (!activity.status || activity.status === 'Não iniciado' || activity.status === CHECKIN_EXTRA_LEGACY_STATUS)) {
      activity.status = 'Iniciado';
    }
  } else if (which === 'checkout') {
    if (timeValue && !activity.checkinAt) {
      activity.checkinAt = checkinIsoFromTimeInput(report.workDate, timeValue, '');
    }
    activity.checkoutAt = timeValue ? checkinIsoFromTimeInput(report.workDate, timeValue, activity.checkoutAt) : '';
  }
  const checkedIn = report.activities.filter(item => item.checkinAt);
  const checkedOut = report.activities.filter(item => item.checkoutAt);
  report.checkinAt = checkedIn.map(item => item.checkinAt).sort()[0] || '';
  report.checkoutAt = report.activities.length && checkedOut.length === report.activities.length
    ? checkedOut.map(item => item.checkoutAt).sort().at(-1) : '';
  report.status = report.checkoutAt ? 'fechado' : report.checkinAt ? 'iniciado' : 'planejado';
  await checkinPersistReports(report, { silent: true });
  toast('Horário da atividade atualizado.');
  renderCheckIn();
}

async function checkinReopenTask(reportId, activityId) {
  const report = checkinCaptureReport(reportId);
  if (!report) return;
  const activity = report.activities.find(item => item.id === activityId);
  if (!activity) return;
  activity.checkoutAt = '';
  if (activity.status === 'Concluído') activity.status = 'Iniciado';
  report.checkoutAt = '';
  report.status = report.activities.some(item => item.checkinAt) ? 'iniciado' : 'planejado';
  await checkinPersistReports(report, { silent: true });
  toast('Tarefa reaberta para edição.');
  renderCheckIn();
}

async function checkinSaveDraft(reportId) {
  const report = checkinCaptureReport(reportId);
  if (!report) return;
  const carryResult = checkinSyncCarryoverForReport(report);
  await checkinPersistWithCarryover(report, carryResult, { silent: false });
  if (carryResult && (carryResult.addedCount > 0 || carryResult.updatedCount > 0)) {
    toast(`Saldo não cumprido puxado automaticamente para ${checkinFormatDate(carryResult.nextDate)}.`);
  } else if (carryResult && (carryResult.deletedReportId || carryResult.removedCount > 0)) {
    toast(`Saldo de ${checkinFormatDate(carryResult.nextDate)} removido automaticamente.`);
  }
  renderCheckIn();
}

function checkinActivityNeedsJustification(activity) {
  const planned = checkinParseNumber(activity?.plannedMeters);
  const executed = checkinParseNumber(activity?.executedMeters);
  const status = checkinResolveMigratedStatus(activity, activity?.checkinAt, activity?.checkoutAt);
  return (planned > 0 && executed < planned)
    || status === 'Não iniciado'
    || status === 'Parcial'
    || status === 'Suspenso';
}

function checkinValidateActivityForCheckout(report, activity, { isReportCheckout = false } = {}) {
  const planned = checkinParseNumber(activity?.plannedMeters);
  const executed = checkinParseNumber(activity?.executedMeters);
  const status = checkinResolveMigratedStatus(activity, activity?.checkinAt, activity?.checkoutAt);
  const isExtra = checkinIsExtraActivity(activity);

  if (planned <= 0 && (isExtra || !isReportCheckout || Boolean(activity?.checkinAt) || Boolean(activity?.checkoutAt) || executed > 0 || status !== 'Não iniciado')) {
    return {
      valid: false,
      field: 'plannedMeters',
      message: isExtra
        ? 'Informe o previsto (> 0) na atividade extra antes de fazer o checkout.'
        : 'Informe o previsto do dia (> 0) antes de fazer o checkout.',
      shortReason: isExtra ? 'tarefa extra sem previsto (> 0)' : 'tarefa sem previsto (> 0)'
    };
  }

  if (isReportCheckout) {
    const isStillOpen = (Boolean(activity?.checkinAt) && !activity?.checkoutAt && status !== 'Concluído')
      || (!activity?.checkoutAt && status === 'Iniciado');
    if (isStillOpen) {
      return {
        valid: false,
        field: 'checkout',
        message: 'Registre a saída da tarefa em andamento antes de finalizar o checkout.',
        shortReason: 'ainda em andamento (sem registro de saída)'
      };
    }
  }

  const needsJustification = checkinActivityNeedsJustification(activity);
  if (needsJustification) {
    if (!String(activity?.problemCode || '').trim()) {
      const isNotStarted = status === 'Não iniciado';
      return {
        valid: false,
        field: 'problemCode',
        message: isNotStarted
          ? 'Atividade com status "Não iniciado": selecione o código do problema (motivo) antes do checkout.'
          : 'Executado abaixo do planejado / não concluído: selecione o código do problema (motivo) antes do checkout.',
        shortReason: isNotStarted ? 'não iniciada sem motivo' : 'abaixo do planejado sem motivo'
      };
    }
    if (activity.problemCode === 'OUTRO' && !String(activity?.problemOther || '').trim()) {
      return {
        valid: false,
        field: 'problemOther',
        message: 'Descreva o outro motivo do problema antes do checkout.',
        shortReason: 'motivo "Outro" sem descrição'
      };
    }
    if (!String(activity?.notes || '').trim()) {
      const isNotStarted = status === 'Não iniciado';
      return {
        valid: false,
        field: 'notes',
        message: isNotStarted
          ? 'Atividade com status "Não iniciado": preencha a observação antes do checkout.'
          : 'Executado abaixo do planejado / não concluído: preencha a observação antes do checkout.',
        shortReason: isNotStarted ? 'não iniciada sem observação' : 'abaixo do planejado sem observação'
      };
    }
  } else if (activity?.problemCode === 'OUTRO' && !String(activity?.problemOther || '').trim()) {
    return {
      valid: false,
      field: 'problemOther',
      message: 'Descreva o outro motivo do imprevisto ou limpe o campo de código do problema.',
      shortReason: 'motivo "Outro" sem descrição'
    };
  }

  return { valid: true };
}

function checkinValidateReportForCheckout(report) {
  const rawActivities = Array.isArray(report?.activities) ? report.activities : [];
  const scopedActivities = rawActivities.filter(activity =>
    (!checkinDisciplineFilter || checkinGetActivityDiscipline(report, activity) === checkinDisciplineFilter)
    && (!checkinShiftFilter || checkinGetActivityShift(report, activity) === checkinShiftFilter)
    && (!checkinAreaFilter || checkinExtractAreaLabel(report, activity) === checkinAreaFilter)
  );
  const hasDayActivities = scopedActivities.some(activity => checkinGetActivityShift(report, activity) !== 'Noturno');
  const isPendingNightShift = activity =>
    !checkinShiftFilter
    && hasDayActivities
    && checkinGetActivityShift(report, activity) === 'Noturno'
    && !activity.checkinAt
    && !activity.checkoutAt
    && !activity.problemCode
    && !activity.problemOther
    && !checkinParseNumber(activity.executedMeters)
    && checkinResolveMigratedStatus(activity, activity.checkinAt, activity.checkoutAt) === 'Não iniciado';

  const issues = [];
  scopedActivities.forEach(activity => {
    if (isPendingNightShift(activity)) return;
    const result = checkinValidateActivityForCheckout(report, activity, { isReportCheckout: true });
    if (!result.valid) {
      issues.push({ report, activity, ...result });
    }
  });
  return issues;
}

function checkinHighlightCheckoutIssues(issues) {
  if (!Array.isArray(issues) || !issues.length) return;
  let focused = false;
  issues.forEach(issue => {
    const row = document.querySelector(`[data-report-card="${CSS.escape(issue.report.id)}"] [data-activity-id="${CSS.escape(issue.activity.id)}"]`);
    if (!row) return;
    let targetEl = null;
    if (issue.field === 'plannedMeters') {
      targetEl = row.querySelector('input[data-activity-field="plannedMeters"]');
    } else if (issue.field === 'problemCode') {
      targetEl = row.querySelector('select[data-activity-field="problemCode"]');
    } else if (issue.field === 'problemOther') {
      targetEl = row.querySelector('input[data-activity-field="problemOther"]');
      if (targetEl) targetEl.style.display = '';
    } else if (issue.field === 'notes') {
      targetEl = row.querySelector('textarea[data-activity-field="notes"]');
    } else if (issue.field === 'checkout') {
      targetEl = row.querySelector('.checkin-task-actions button');
    }
    if (targetEl && issue.field !== 'checkout') {
      targetEl.classList.add('checkin-problem-needed');
    }
    if (!focused) {
      focused = true;
      (targetEl || row).scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (targetEl && typeof targetEl.focus === 'function') targetEl.focus();
    }
  });
}

async function checkinRegister(reportId, action, activityId) {
  const report = checkinCaptureReport(reportId);
  if (!report) return;
  const activity = report.activities.find(item => item.id === activityId);
  if (!activity) return toast('Selecione uma tarefa para registrar o horario.', true);

  const row = document.querySelector(`[data-report-card="${CSS.escape(reportId)}"] [data-activity-id="${CSS.escape(activityId)}"]`);
  const checkinTimeInput = row?.querySelector('input[data-activity-field="checkinTime"]');
  const checkoutTimeInput = row?.querySelector('input[data-activity-field="checkoutTime"]');
  const typedCheckinTime = checkinTimeInput ? String(checkinTimeInput.value || '').trim() : '';
  const typedCheckoutTime = checkoutTimeInput ? String(checkoutTimeInput.value || '').trim() : '';

  if (action === 'checkin') {
    const taskContractor = activity.contractor || report.contractor;
    const availableCompanies = checkinCompanies();
    if (!taskContractor && availableCompanies.length) {
      const selectEl = document.querySelector(`[data-activity-id="${CSS.escape(activityId)}"] select[data-activity-field="contractor"]`)
        || document.querySelector(`[data-report-card="${CSS.escape(reportId)}"] select[data-header-field="contractor"]`);
      if (selectEl) selectEl.focus();
      return toast('Selecione a empresa / empreiteira da tarefa antes de fazer o check-in.', true);
    }
    if (activity.actualCrew === null || activity.actualCrew === undefined || activity.actualCrew === '') return toast('Informe o efetivo real desta tarefa antes do check-in.', true);
    if (Number(activity.actualCrew) < 1) return toast('Informe ao menos uma pessoa nesta tarefa antes do check-in.', true);
    report.actualCrew = checkinActualCrewTotal(report);
  } else if (action !== 'checkout') {
    return;
  }

  if (action === 'checkout' && !activity.checkinAt && !typedCheckinTime) {
    return toast('Registre a entrada desta tarefa antes da saida.', true);
  }
  if (action === 'checkout') {
    const validation = checkinValidateActivityForCheckout(report, activity, { isReportCheckout: false });
    if (!validation.valid) {
      checkinHighlightCheckoutIssues([{ report, activity, ...validation }]);
      return toast(validation.message, true);
    }
  }

  const now = new Date().toISOString();
  if (action === 'checkin') {
    activity.checkinAt = typedCheckinTime
      ? checkinIsoFromTimeInput(report.workDate, typedCheckinTime, now)
      : now;
    if (!activity.status || activity.status === 'Não iniciado' || activity.status === CHECKIN_EXTRA_LEGACY_STATUS) {
      activity.status = 'Iniciado';
    }
  } else {
    if (!activity.checkinAt && typedCheckinTime) {
      activity.checkinAt = checkinIsoFromTimeInput(report.workDate, typedCheckinTime, now);
    }
    activity.checkoutAt = typedCheckoutTime
      ? checkinIsoFromTimeInput(report.workDate, typedCheckoutTime, now)
      : now;
    const planned = checkinParseNumber(activity.plannedMeters);
    const executed = checkinParseNumber(activity.executedMeters);
    if (activity.status !== 'Suspenso') {
      if (planned > 0 && executed >= planned) {
        activity.status = 'Concluído';
      } else if (planned > 0 && executed < planned) {
        activity.status = 'Parcial';
      } else if (planned === 0 && executed > 0) {
        activity.status = 'Concluído';
      }
    }
  }

  const checkedIn = report.activities.filter(item => item.checkinAt);
  const checkedOut = report.activities.filter(item => item.checkoutAt);
  report.checkinAt = checkedIn.map(item => item.checkinAt).sort()[0] || '';
  report.checkoutAt = report.activities.length && checkedOut.length === report.activities.length
    ? checkedOut.map(item => item.checkoutAt).sort().at(-1) : '';
  report.status = report.checkoutAt ? 'fechado' : report.checkinAt ? 'iniciado' : 'planejado';
  const carryResult = action === 'checkout' ? checkinSyncCarryoverForReport(report) : null;
  await checkinPersistWithCarryover(report, carryResult, { silent: false });
  if (carryResult && (carryResult.addedCount > 0 || carryResult.updatedCount > 0)) {
    const remaining = checkinActivityRemainingMeters(activity);
    toast(remaining > 0
      ? `Saldo não cumprido (${checkinNumber(remaining)} ${activity.unit || 'm'}) puxado automaticamente para ${checkinFormatDate(carryResult.nextDate)}.`
      : `Saldo pendente atualizado para ${checkinFormatDate(carryResult.nextDate)}.`);
  } else if (carryResult && (carryResult.deletedReportId || carryResult.removedCount > 0)) {
    toast(`Saldo de ${checkinFormatDate(carryResult.nextDate)} removido automaticamente.`);
  }
  renderCheckIn();
}

function checkinProblemLabel(code, other = '') {
  if (code === 'OUTRO') return `Outro${other ? `: ${other}` : ''}`;
  const item = CHECKIN_PROBLEMS.find(([value]) => value === code);
  return item ? `${item[0]} - ${item[1]}` : '';
}

function checkinExtraReasonFields() {
  return `<label class="wide"><span>Motivo / imprevisto (opcional)</span><select name="extraReasonCode" onchange="checkinToggleExtraReasonOther(this)"><option value="">Sem imprevisto / opcional</option>${CHECKIN_PROBLEMS.map(([code, label]) => `<option value="${code}">${code === 'OUTRO' ? 'Outro' : `${code} - ${label}`}</option>`).join('')}</select></label>
    <label class="wide" data-extra-reason-other style="display:none"><span>Descreva o motivo</span><input name="extraReasonOther" maxlength="500" placeholder="Descreva o motivo"></label>
    <label class="wide"><span>Observação da atividade extra (opcional)</span><input name="extraNotes" maxlength="500" placeholder="Observações ou detalhes adicionais"></label>`;
}

function checkinToggleExtraReasonOther(select) {
  const field = select.closest('form')?.querySelector('[data-extra-reason-other]');
  const input = field?.querySelector('input[name="extraReasonOther"]');
  const show = select.value === 'OUTRO';
  if (field) field.style.display = show ? '' : 'none';
  if (input) input.required = false;
}

function checkinExtraReasonFromForm(data) {
  const parts = [];
  if (data.extraReasonCode === 'OUTRO') {
    const other = String(data.extraReasonOther || '').trim();
    parts.push(other ? checkinProblemLabel('OUTRO', other) : 'Outro motivo');
  } else if (data.extraReasonCode) {
    const label = checkinProblemLabel(String(data.extraReasonCode || '').trim());
    if (label) parts.push(label);
  }
  const extraNotes = String(data.extraNotes || '').trim();
  if (extraNotes) parts.push(extraNotes);
  return parts.join(' · ');
}

function checkinFormatWhatsAppActivity(report, activity, index, { isCheckout, isCheckedInSection, isScheduledSection = false }) {
  const plannedNum = checkinParseNumber(activity.plannedMeters);
  const executedNum = checkinParseNumber(activity.executedMeters);
  const planned = checkinNumber(plannedNum);
  const executed = checkinNumber(executedNum);
  const pct = plannedNum > 0 ? `${checkinNumber((executedNum / plannedNum) * 100, 0)}%` : '';
  const unit = activity.unit || 'm';
  const actDiscipline = checkinGetActivityDiscipline(report, activity) || report.discipline || '';
  const actShift = checkinGetActivityShift(report, activity);
  const shiftBadge = actShift === 'Noturno' ? '🌙 *Noturno*' : '☀️ *Diurno*';
  const actContractor = checkinUniqueContractors([activity.contractor]).join(', ');
  const statusLabel = checkinResolveMigratedStatus(activity, activity.checkinAt, activity.checkoutAt);
  const codeTag = [activity.pstItem, activity.scheduleId].filter(Boolean).join(' · ');
  const title = codeTag ? `[${codeTag}] ${activity.activity || 'Atividade'}` : (activity.activity || 'Atividade');

  const block = [];
  block.push(`*${index + 1}. ${title}*`);
  block.push(`📍 *Local:* ${activity.location || 'Local não informado'}${actDiscipline ? ` _(${actDiscipline})_` : ''} · ${shiftBadge}`);

  if (isCheckedInSection || Number(activity.actualCrew) > 0 || actContractor) {
    const crewParts = [];
    if (actContractor) crewParts.push(`*Empresa:* ${actContractor}`);
    if (isCheckedInSection || Number(activity.actualCrew) > 0) {
      crewParts.push(`*Efetivo:* ${Number(activity.actualCrew || 0)} pessoa(s)`);
    }
    if (crewParts.length) block.push(`👷 ${crewParts.join(' · ')}`);
  }

  if (Number(activity.ptaCount) || Number(activity.forkliftCount)) {
    block.push(`🚜 *Equipamentos:* ${Number(activity.ptaCount || 0)} PTA · ${Number(activity.forkliftCount || 0)} empilhadeira(s)`);
  }

  if (isScheduledSection) {
    block.push(`📏 *Previsto:* ${planned} ${unit} · *Status:* Programada para o Turno Noturno`);
  } else if (isCheckout) {
    block.push(`📏 *Volume:* Previsto ${planned} ${unit} → Executado ${executed} ${unit}${pct ? ` (${pct})` : ''}`);
    block.push(`📌 *Status:* ${statusLabel}${!isCheckedInSection ? ' _(Sem check-in)_' : ''}`);
  } else {
    block.push(`📏 *Previsto:* ${planned} ${unit}${!isCheckedInSection ? ` · *Status:* ${statusLabel} _(Sem check-in)_` : ''}`);
  }

  if (isCheckedInSection) {
    block.push(`🕒 *Horário:* Entrada ${checkinFormatTime(activity.checkinAt)}${isCheckout ? ` · Saída ${checkinFormatTime(activity.checkoutAt)}` : ''}`);
  }

  if (checkinIsExtraActivity(activity)) {
    block.push('➕ *Informação:* Atividade extra (não programada)');
  }

  if (checkinIsCarryoverActivity(activity) && activity.carryoverFromDate) {
    block.push(`↩️ *Saldo pendente:* Puxado de ${checkinFormatDate(activity.carryoverFromDate)}`);
  } else if (checkinParseNumber(activity.carryoverAddedMeters) > 0 && activity.carryoverFromDate) {
    block.push(`↩️ *Saldo somado:* +${checkinNumber(activity.carryoverAddedMeters)} ${unit} de ${checkinFormatDate(activity.carryoverFromDate)} (prog. dia: ${checkinNumber(checkinActivityOriginalPlannedMeters(activity))} ${unit})`);
  }

  if (activity.problemCode || activity.problemOther) {
    block.push(`⚠️ *Motivo / Desvio:* ${checkinProblemLabel(activity.problemCode, activity.problemOther) || activity.problemOther}`);
  }

  if (activity.notes) {
    block.push(`💬 *Explanação / Obs.:* ${activity.notes}`);
  }

  return block.join('\n');
}

function checkinBuildWhatsApp(report, action) {
  const isCheckout = action === 'checkout';
  const rawActivities = Array.isArray(report.activities) ? report.activities : [];
  const allActivities = rawActivities.filter(activity =>
    (!checkinDisciplineFilter || checkinGetActivityDiscipline(report, activity) === checkinDisciplineFilter)
    && (!checkinShiftFilter || checkinGetActivityShift(report, activity) === checkinShiftFilter)
  );
  const checkedInActivities = allActivities.filter(activity => Boolean(activity.checkinAt || activity.checkoutAt));
  const isPendingNightShift = activity =>
    !checkinShiftFilter
    && checkinGetActivityShift(report, activity) === 'Noturno'
    && !activity.checkinAt
    && !activity.checkoutAt
    && !activity.problemCode
    && !activity.problemOther
    && !Number(activity.executedMeters);

  const nightScheduledActivities = allActivities.filter(isPendingNightShift);
  const notCheckedInActivities = allActivities.filter(
    activity => !activity.checkinAt && !activity.checkoutAt && !isPendingNightShift(activity)
  );

  const activeContractors = checkinUniqueContractors(
    (checkedInActivities.length ? checkedInActivities : allActivities).map(activity => activity.contractor)
  );
  const headerContractors = (activeContractors.length ? activeContractors : checkinUniqueContractors([
    ...allActivities.map(activity => activity.contractor),
    report.contractor
  ])).join(', ') || '—';

  const checkoutTimes = allActivities.map(a => a.checkoutAt).filter(Boolean).sort();
  const checkinTimes = allActivities.map(a => a.checkinAt).filter(Boolean).sort();
  const headerExitTime = report.checkoutAt || checkoutTimes.at(-1) || new Date().toISOString();
  const headerEntryTime = report.checkinAt || checkinTimes[0] || new Date().toISOString();
  const totalCrew = allActivities.reduce((sum, activity) => sum + (Number(activity.actualCrew) || 0), 0);
  const totalPta = allActivities.reduce((sum, activity) => sum + (Number(activity.ptaCount) || 0), 0);
  const totalForklift = allActivities.reduce((sum, activity) => sum + (Number(activity.forkliftCount) || 0), 0);
  const withoutCheckinCount = Math.max(0, allActivities.length - checkedInActivities.length - nightScheduledActivities.length);
  const shiftHeaderLabel = checkinShiftFilter
    ? ` · *Turno:* ${checkinShiftFilter === 'Noturno' ? '🌙 Noturno' : '☀️ Diurno'}`
    : '';

  const lines = [
    `📋 *${isCheckout ? 'CHECK-OUT' : 'CHECK-IN'} DIÁRIO — ${report.dh}*`,
    '━━━━━━━━━━━━━━━━━━━━',
    `📅 *Data:* ${checkinFormatDate(report.workDate)}${shiftHeaderLabel}${isCheckout ? ` · *Saída:* ${checkinFormatTime(headerExitTime)}` : ` · *Entrada:* ${checkinFormatTime(headerEntryTime)}`}`,
    `👷 *Engenheiro:* ${report.engineer}`,
    `🏢 *Empreiteira:* ${headerContractors}`,
    `🛡️ *Eng. responsável HC:* ${report.hcEngineer || report.engineer}`,
    `🚜 *Equipamentos:* ${totalPta} PTA · ${totalForklift} empilhadeira(s)`,
    `👥 *Efetivo real em campo:* ${totalCrew} pessoa(s)`,
    `📊 *Resumo:* ${checkedInActivities.length} com check-in · ${withoutCheckinCount} sem check-in${nightScheduledActivities.length ? ` · ${nightScheduledActivities.length} turno noturno` : ''} (Total: ${allActivities.length})`
  ];

  if (checkedInActivities.length) {
    lines.push(
      '',
      '━━━━━━━━━━━━━━━━━━━━',
      `✅ *ATIVIDADES COM CHECK-IN${isCheckout ? ' / EXECUTADAS' : ' (INICIADAS)'} (${checkedInActivities.length})*`,
      '━━━━━━━━━━━━━━━━━━━━',
      '',
      checkedInActivities
        .map((activity, index) => checkinFormatWhatsAppActivity(report, activity, index, { isCheckout, isCheckedInSection: true }))
        .join('\n\n────────────────────\n\n')
    );
  }

  if (notCheckedInActivities.length) {
    lines.push(
      '',
      '━━━━━━━━━━━━━━━━━━━━',
      `⚠️ *ATIVIDADES SEM CHECK-IN / JUSTIFICATIVAS (${notCheckedInActivities.length})*`,
      '━━━━━━━━━━━━━━━━━━━━',
      '',
      notCheckedInActivities
        .map((activity, index) => checkinFormatWhatsAppActivity(report, activity, index, { isCheckout, isCheckedInSection: false }))
        .join('\n\n────────────────────\n\n')
    );
  }

  if (nightScheduledActivities.length) {
    lines.push(
      '',
      '━━━━━━━━━━━━━━━━━━━━',
      `🌙 *PROGRAMADAS PARA O TURNO NOTURNO (${nightScheduledActivities.length})*`,
      '━━━━━━━━━━━━━━━━━━━━',
      '',
      nightScheduledActivities
        .map((activity, index) => checkinFormatWhatsAppActivity(report, activity, index, { isCheckout, isCheckedInSection: false, isScheduledSection: true }))
        .join('\n\n────────────────────\n\n')
    );
  }

  return lines.join('\n');
}

function checkinCopyWhatsApp(reportId, action) {
  const report = checkinCaptureReport(reportId) || checkinGetReport(reportId);
  if (!report) return;
  if (action === 'checkout') {
    const issues = checkinValidateReportForCheckout(report);
    if (issues.length) {
      checkinHighlightCheckoutIssues(issues);
      const first = issues[0];
      const taskName = first.activity.activity || first.activity.pstItem || 'Tarefa';
      return toast(`Checkout bloqueado: ${issues.length} tarefa(s) pendente(s) de tratamento. "${taskName}" — ${first.shortReason}.`, true);
    }
  }
  checkinPersistReports(report, { silent: true });
  const text = checkinBuildWhatsApp(report, action);
  const fallbackCopy = () => {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed'; area.style.opacity = '0';
    document.body.appendChild(area); area.select();
    const copied = document.execCommand('copy'); area.remove();
    if (copied) toast('Resumo copiado. Cole no WhatsApp.');
    else toast('Não foi possível copiar o resumo.', true);
  };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => toast('Resumo copiado. Cole no WhatsApp.')).catch(fallbackCopy);
  else fallbackCopy();
}

function checkinCopyDayWhatsApp(action) {
  checkinSyncFiltersFromDom();
  const isCheckout = action === 'checkout';
  document.querySelectorAll('[data-report-card]').forEach(card => {
    const repId = card.dataset.reportCard;
    const captured = checkinCaptureReport(repId);
    if (captured) {
      const idx = checkinReports.findIndex(r => r.id === repId);
      if (idx >= 0) checkinReports[idx] = captured;
    }
  });
  const matchingReports = checkinReports.filter(report => report.workDate === checkinSelectedDate
    && checkinEngineerMatchesFilter(report.engineer, checkinEngineerFilter)
    && (!checkinDhFilter || report.dh === checkinDhFilter)
    && (report.activities || []).some(activity =>
      (!checkinDisciplineFilter || checkinGetActivityDiscipline(report, activity) === checkinDisciplineFilter)
      && (!checkinShiftFilter || checkinGetActivityShift(report, activity) === checkinShiftFilter)
      && (!checkinAreaFilter || checkinExtractAreaLabel(report, activity) === checkinAreaFilter)));
  if (isCheckout) {
    if (!matchingReports.length) return toast(`Nenhuma atividade encontrada em ${checkinFormatDate(checkinSelectedDate)}.`, true);
    const allIssues = matchingReports.flatMap(report => checkinValidateReportForCheckout(report));
    if (allIssues.length) {
      checkinHighlightCheckoutIssues(allIssues);
      const first = allIssues[0];
      const taskName = first.activity.activity || first.activity.pstItem || 'Tarefa';
      return toast(`Checkout do dia bloqueado: ${allIssues.length} tarefa(s) pendente(s) de tratamento. [${first.report.dh || 'DH'}] "${taskName}" — ${first.shortReason}.`, true);
    }
  }
  const dayReports = isCheckout
    ? matchingReports
    : matchingReports.filter(report => (report.activities || []).some(activity =>
      (!checkinDisciplineFilter || checkinGetActivityDiscipline(report, activity) === checkinDisciplineFilter)
      && (!checkinShiftFilter || checkinGetActivityShift(report, activity) === checkinShiftFilter)
      && (!checkinAreaFilter || checkinExtractAreaLabel(report, activity) === checkinAreaFilter)
      && activity.checkinAt));
  if (!dayReports.length) return toast(`Nenhum ${isCheckout ? 'checkout' : 'check-in'} registrado em ${checkinFormatDate(checkinSelectedDate)}.`, true);
  const text = dayReports
    .sort((a, b) => a.dh.localeCompare(b.dh) || a.engineer.localeCompare(b.engineer, 'pt-BR'))
    .map(report => checkinBuildWhatsApp(report, action))
    .join('\n\n--------------------\n\n');
  checkinCopyText(text, `Todos os ${isCheckout ? 'checkouts' : 'check-ins'} do dia foram copiados.`);
}

function checkinCopyText(text, successMessage) {
  const fallbackCopy = () => {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed'; area.style.opacity = '0';
    document.body.appendChild(area); area.select();
    const copied = document.execCommand('copy'); area.remove();
    if (copied) toast(successMessage);
    else toast('NÃ£o foi possÃ­vel copiar o resumo.', true);
  };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => toast(successMessage)).catch(fallbackCopy);
  else fallbackCopy();
}

function checkinSetTab(tab) {
  checkinSyncFiltersFromDom();
  checkinActiveTab = ['diario', 'mapa', 'resumo', 'planejamento', 'curva'].includes(tab) ? tab : 'diario';
  renderCheckIn();
}

function checkinOpenSummaryFromDaily() {
  const bounds = checkinWeekBounds(checkinSelectedDate);
  checkinSummaryStart = bounds.start;
  checkinSummaryEnd = bounds.end;
  checkinSummaryDh = checkinDhFilter || '';
  checkinSummaryArea = checkinAreaFilter || '';
  checkinSummaryDiscipline = checkinDisciplineFilter || '';
  checkinSummaryEngineer = checkinEngineerFilter || '';
  checkinSummaryCompany = checkinCompanyFilter || '';
  checkinActiveTab = 'resumo';
  renderCheckIn();
}

async function checkinSetDay(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(String(value).trim())) return;
  checkinSelectedDate = String(value).trim();
  await checkinSyncCarryoverFromPreviousDay(checkinSelectedDate, { persist: true });
  if (checkinRefreshDailyDom()) return;
  renderCheckIn();
}

function checkinSetDailyFilter(key, value) {
  checkinSyncFiltersFromDom();
  if (key === 'discipline') checkinDisciplineFilter = value;
  if (key === 'shift') checkinShiftFilter = value;
  if (key === 'engineer') checkinEngineerFilter = value;
  if (key === 'dh') checkinDhFilter = value;
  if (key === 'area') checkinAreaFilter = value;
  if (key === 'company') checkinCompanyFilter = value;
  if (checkinRefreshDailyDom()) return;
  renderCheckIn();
}

function checkinRenderSummaryResults() {
  const searchNorm = checkinNormalizeSearchText(checkinSummarySearch);
  const reports = checkinReports.filter(report =>
    (!checkinSummaryStart || report.workDate >= checkinSummaryStart)
    && (!checkinSummaryEnd || report.workDate <= checkinSummaryEnd)
    && (!checkinSummaryDh || report.dh === checkinSummaryDh)
    && checkinEngineerMatchesFilter(report.engineer, checkinSummaryEngineer)
  );

  const areaMap = new Map();
  const activityMap = new Map();
  let totalPlanned = 0;
  let totalExecuted = 0;
  let totalEntries = 0;

  reports.forEach(report => {
    (report.activities || []).forEach(activity => {
      const discipline = checkinGetActivityDiscipline(report, activity) || 'Sem disciplina';
      const company = checkinGetActivityCompany(report, activity, { onlyWhenStarted: true });
      const areaLabel = checkinExtractAreaLabel(report, activity);

      if (checkinSummaryDiscipline && discipline !== checkinSummaryDiscipline) return;
      if (checkinSummaryCompany && company !== checkinSummaryCompany) return;
      if (checkinSummaryArea && areaLabel !== checkinSummaryArea) return;
      if (searchNorm) {
        const haystack = checkinNormalizeSearchText([
          areaLabel, report.dh, report.engineer, company, discipline,
          activity.pstItem, activity.scheduleId, activity.location, activity.activity
        ].filter(Boolean).join(' '));
        if (!haystack.includes(searchNorm)) return;
      }

      const origPlanned = checkinActivityOriginalPlannedMeters(activity);
      const executed = checkinParseNumber(activity.executedMeters);
      const unit = activity.unit || 'm';
      const recKey = checkinActivityRecurrenceKey(report.dh, activity) || `${report.dh}|${activity.id}`;

      totalPlanned += origPlanned;
      totalExecuted += executed;
      totalEntries += 1;

      // Agrupamento por Área / Frente (ex.: CAG 4, CAG 3, DH 04...)
      const areaEntry = areaMap.get(areaLabel) || {
        area: areaLabel,
        dh: report.dh,
        uniqueKeys: new Set(),
        entries: 0,
        planned: 0,
        executed: 0
      };
      areaEntry.uniqueKeys.add(recKey);
      areaEntry.entries += 1;
      areaEntry.planned = Math.round((areaEntry.planned + origPlanned) * 100) / 100;
      areaEntry.executed = Math.round((areaEntry.executed + executed) * 100) / 100;
      areaMap.set(areaLabel, areaEntry);

      // Agrupamento por Atividade recorrente
      const actEntry = activityMap.get(recKey) || {
        key: recKey,
        dh: report.dh,
        area: areaLabel,
        discipline,
        pstItem: activity.pstItem || '',
        scheduleId: activity.scheduleId || '',
        location: activity.location || '',
        activity: activity.activity || '',
        unit,
        engineers: new Set(),
        days: new Map(),
        planned: 0,
        executed: 0
      };
      if (report.engineer) actEntry.engineers.add(report.engineer);
      if (!actEntry.pstItem && activity.pstItem) actEntry.pstItem = activity.pstItem;
      if (!actEntry.scheduleId && activity.scheduleId) actEntry.scheduleId = activity.scheduleId;
      if (!actEntry.location && activity.location) actEntry.location = activity.location;
      if (!actEntry.activity && activity.activity) actEntry.activity = activity.activity;
      if (Array.isArray(activity.subItems) && activity.subItems.length) actEntry.subItems = activity.subItems;
      actEntry.planned = Math.round((actEntry.planned + origPlanned) * 100) / 100;
      actEntry.executed = Math.round((actEntry.executed + executed) * 100) / 100;

      const dayRow = actEntry.days.get(report.workDate) || { date: report.workDate, planned: 0, executed: 0, carryOnly: true };
      dayRow.planned = Math.round((dayRow.planned + origPlanned) * 100) / 100;
      dayRow.executed = Math.round((dayRow.executed + executed) * 100) / 100;
      if (!checkinIsCarryoverActivity(activity)) dayRow.carryOnly = false;
      actEntry.days.set(report.workDate, dayRow);

      activityMap.set(recKey, actEntry);
    });
  });

  totalPlanned = Math.round(totalPlanned * 100) / 100;
  totalExecuted = Math.round(totalExecuted * 100) / 100;
  const totalRemaining = Math.max(0, Math.round((totalPlanned - totalExecuted) * 100) / 100);
  const totalPct = totalPlanned > 0 ? Math.round((totalExecuted / totalPlanned) * 100) : (totalExecuted > 0 ? 100 : 0);

  const areaRows = [...areaMap.values()].sort((a, b) => {
    const aCag = /^CAG\s+/i.test(a.area) ? 0 : 1;
    const bCag = /^CAG\s+/i.test(b.area) ? 0 : 1;
    if (aCag !== bCag) return aCag - bCag;
    return a.area.localeCompare(b.area, 'pt-BR', { numeric: true });
  });

  const allActivityRows = [...activityMap.values()]
    .map(item => {
      const sortedDays = [...item.days.values()].sort((a, b) => a.date.localeCompare(b.date));
      const remaining = Math.max(0, Math.round((item.planned - item.executed) * 100) / 100);
      const excess = item.executed > item.planned ? Math.round((item.executed - item.planned) * 100) / 100 : 0;
      const pct = item.planned > 0 ? Math.round((item.executed / item.planned) * 100) : (item.executed > 0 ? 100 : 0);
      return { ...item, sortedDays, daysCount: sortedDays.length, remaining, excess, pct };
    })
    .sort((a, b) => b.daysCount - a.daysCount || a.area.localeCompare(b.area, 'pt-BR', { numeric: true }) || b.planned - a.planned);

  const visibleActivityRows = checkinSummaryRepeatedOnly
    ? allActivityRows.filter(item => item.daysCount > 1)
    : allActivityRows;
  const repeatedCount = allActivityRows.filter(item => item.daysCount > 1).length;

  const periodText = checkinSummaryStart && checkinSummaryEnd
    ? `${checkinFormatDate(checkinSummaryStart)} a ${checkinFormatDate(checkinSummaryEnd)}`
    : 'Todo o período';

  return `
    <section class="checkin-metrics">
      <article><small>TOTAL PROGRAMADO</small><strong>${checkinNumber(totalPlanned)} m</strong></article>
      <article><small>TOTAL INSTALADO</small><strong style="color:${totalPct >= 100 ? '#15803d' : '#0f172a'}">${checkinNumber(totalExecuted)} m (${totalPct}%)</strong></article>
      <article><small>FALTA INSTALAR (SALDO)</small><strong style="color:${totalRemaining > 0 ? '#b45309' : '#15803d'}">${checkinNumber(totalRemaining)} m</strong></article>
      <article><small>ATIVIDADES ÚNICAS</small><strong>${allActivityRows.length}</strong><small style="display:block;margin-top:2px;font-size:10px;color:#475569;font-weight:700;">${repeatedCount} repetida(s) · ${totalEntries} apontamento(s)</small></article>
    </section>

    <article class="checkin-report-card">
      <header class="checkin-report-head">
        <div>
          <p class="eyebrow">VISÃO POR FRENTE / ÁREA (CAG E DATA HALL)</p>
          <h2>Resumo por Área (${areaRows.length})</h2>
          <p>Clique em uma área (ex.: CAG 4) para filtrar o detalhamento abaixo · Período: ${esc(periodText)}</p>
        </div>
        ${checkinSummaryArea ? `<button class="button button-outline compact" onclick="checkinSetSummaryFilter('area', '')">Limpar filtro de área (${esc(checkinSummaryArea)})</button>` : ''}
      </header>
      ${areaRows.length ? `<div class="checkin-activity-table-wrap"><table class="checkin-activity-table checkin-plan-table">
        <thead><tr>
          <th>Área / Frente</th>
          <th>Atividades únicas</th>
          <th>Total Programado</th>
          <th>Já Instalado</th>
          <th>Falta (Saldo)</th>
          <th>% Avanço</th>
        </tr></thead>
        <tbody>
          ${areaRows.map(row => {
    const remaining = Math.max(0, Math.round((row.planned - row.executed) * 100) / 100);
    const pct = row.planned > 0 ? Math.round((row.executed / row.planned) * 100) : (row.executed > 0 ? 100 : 0);
    const barClass = pct >= 100 ? '' : pct >= 50 ? 'is-warn' : 'is-low';
    const isActive = checkinSummaryArea === row.area;
    return `<tr>
              <td><button type="button" class="checkin-area-row-btn ${isActive ? 'is-active' : ''}" onclick="checkinSetSummaryFilter('area', '${esc(isActive ? '' : row.area)}')">${esc(row.area)}${row.area !== row.dh ? ` <small style="color:#64748b;font-weight:600;">(${esc(row.dh)})</small>` : ''}</button></td>
              <td><strong>${row.uniqueKeys.size}</strong> <small>(${row.entries} dia/apont.)</small></td>
              <td><strong>${checkinNumber(row.planned)} m</strong></td>
              <td style="color:#15803d;font-weight:800;">${checkinNumber(row.executed)} m</td>
              <td style="color:${remaining > 0 ? '#b45309' : '#15803d'};font-weight:800;">${checkinNumber(remaining)} m</td>
              <td style="min-width:130px;">
                <strong>${pct}%</strong>
                <div class="checkin-mini-bar" style="margin-top:4px;"><div class="checkin-mini-bar-fill ${barClass}" style="width:${Math.min(100, Math.max(0, pct))}%"></div></div>
              </td>
            </tr>`;
  }).join('')}
        </tbody>
      </table></div>` : `<div class="checkin-empty"><p>Nenhuma área encontrada para o período e filtros selecionados.</p></div>`}
    </article>

    <article class="checkin-report-card">
      <header class="checkin-report-head">
        <div>
          <p class="eyebrow">CONSOLIDADO DE ATIVIDADES RECORRENTES</p>
          <h2>Total Programado x Instalado por Atividade (${visibleActivityRows.length})</h2>
          <p>Soma automática dos dias em que a mesma atividade foi programada no período (sem duplicar saldo remanejado).</p>
        </div>
        <label style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;cursor:pointer;">
          <input type="checkbox" ${checkinSummaryRepeatedOnly ? 'checked' : ''} onchange="checkinSetSummaryFilter('repeatedOnly', this.checked)">
          Mostrar apenas atividades repetidas (2+ dias)
        </label>
      </header>
      ${visibleActivityRows.length ? `<div class="checkin-activity-table-wrap"><table class="checkin-activity-table checkin-plan-table">
        <thead><tr>
          <th>Área / Disciplina</th>
          <th>Item / Cronograma</th>
          <th>Local e Atividade</th>
          <th>Programação por dia</th>
          <th>Total Programado</th>
          <th>Total Instalado</th>
          <th>Falta (Saldo)</th>
          <th>% Avanço</th>
          <th>Ação</th>
        </tr></thead>
        <tbody>
          ${visibleActivityRows.map(item => {
    const isOver = item.excess > 0 && item.planned > 0;
    const barClass = isOver ? 'is-warn' : item.pct >= 100 ? '' : item.pct >= 50 ? 'is-warn' : 'is-low';
    const subSum = checkinSubItemsSummary(item.subItems);
    const dayChips = item.sortedDays.map(d => {
      const shortDate = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${d.date}T12:00:00`));
      const isCarryChip = d.carryOnly && d.planned === 0 && d.executed === 0;
      const chipClass = isCarryChip ? '' : d.planned > 0 && d.executed > d.planned ? 'is-over' : d.planned > 0 && d.executed >= d.planned ? 'is-done' : d.executed > 0 ? 'is-partial' : '';
      const label = isCarryChip ? `${shortDate}: saldo` : `${shortDate}: ${checkinNumber(d.executed)}/${checkinNumber(d.planned)} ${esc(item.unit)}`;
      return `<button type="button" class="checkin-day-chip ${chipClass}" onclick="checkinJumpToDay('${esc(d.date)}','${esc(item.dh)}','${esc(item.area)}')" title="Clique para abrir ${checkinFormatDate(d.date)} no Diário e conferir/corrigir">${label}</button>`;
    }).join('');
    return `<tr>
              <td><strong>${esc(item.area)}</strong><small>${esc(item.discipline)}</small></td>
              <td><strong>${esc(item.pstItem || '—')}</strong><small>${esc(item.scheduleId || '—')}</small></td>
              <td><strong>${esc(item.location || '—')}</strong><small>${esc(item.activity || '—')}</small>${subSum ? `<small style="display:block;margin-top:3px;color:#0369a1;font-weight:700;">🔧 ${subSum.done}/${subSum.total}${subSum.pendingLabels.length ? ` · Falta: ${esc(subSum.pendingLabels.join(', '))}` : ' · Concluídas'}</small>` : ''}</td>
              <td style="min-width:210px;">
                <small style="font-weight:700;color:#334155;">${item.daysCount} dia(s) <span style="font-weight:500;color:#64748b;">(clique no dia para editar)</span></small>
                <div class="checkin-day-chips">${dayChips}</div>
              </td>
              <td><strong>${checkinNumber(item.planned)} ${esc(item.unit)}</strong></td>
              <td style="color:${isOver ? '#b45309' : '#15803d'};font-weight:800;">${checkinNumber(item.executed)} ${esc(item.unit)}</td>
              <td style="color:${isOver ? '#b91c1c' : item.remaining > 0 ? '#b45309' : '#15803d'};font-weight:800;">${isOver ? `⚠️ Excedeu +${checkinNumber(item.excess)} ${esc(item.unit)}` : item.remaining > 0 ? `${checkinNumber(item.remaining)} ${esc(item.unit)}` : `0 ${esc(item.unit)}`}</td>
              <td style="min-width:120px;">
                <strong style="color:${isOver ? '#b91c1c' : 'inherit'}">${item.pct}%</strong>
                <div class="checkin-mini-bar" style="margin-top:4px;"><div class="checkin-mini-bar-fill ${barClass}" style="width:${Math.min(100, Math.max(0, item.pct))}%"></div></div>
              </td>
              <td><button type="button" class="button button-outline compact" onclick="checkinOpenTaskEditor('${esc(item.key)}','${esc(checkinSummaryStart)}','${esc(checkinSummaryEnd)}')">✏️ Editar</button></td>
            </tr>`;
  }).join('')}
        </tbody>
      </table></div>` : `<div class="checkin-empty"><p>Nenhuma atividade encontrada para os filtros selecionados.</p></div>`}
    </article>
  `;
}

function checkinRenderSummary(engineers, dataHalls, areas, disciplines, companies) {
  return `
    <div class="checkin-summary-quick-periods">
      <button type="button" class="button button-outline compact" onclick="checkinSetSummaryPeriod('thisWeek')">Semana atual</button>
      <button type="button" class="button button-outline compact" onclick="checkinSetSummaryPeriod('prevWeek')">Semana anterior</button>
      <button type="button" class="button button-outline compact" onclick="checkinSetSummaryPeriod('thisMonth')">Mês atual</button>
      <button type="button" class="button button-outline compact" onclick="checkinSetSummaryPeriod('all')">Todo o histórico</button>
    </div>
    <section class="checkin-filter-panel">
      <label><span>De</span><input type="date" data-checkin-summary-start value="${checkinSummaryStart}" oninput="checkinSetSummaryRange('start', this.value)" onchange="checkinSetSummaryRange('start', this.value)"></label>
      <label><span>Até</span><input type="date" data-checkin-summary-end value="${checkinSummaryEnd}" oninput="checkinSetSummaryRange('end', this.value)" onchange="checkinSetSummaryRange('end', this.value)"></label>
      <label><span>Área / CAG</span><select onchange="checkinSetSummaryFilter('area', this.value)">${checkinSelectOptions(areas, checkinSummaryArea, 'Todas')}</select></label>
      <label><span>Data Hall</span><select onchange="checkinSetSummaryFilter('dh', this.value)">${checkinSelectOptions(dataHalls, checkinSummaryDh, 'Todos')}</select></label>
      <label><span>Disciplina</span><select onchange="checkinSetSummaryFilter('discipline', this.value)">${checkinSelectOptions(disciplines, checkinSummaryDiscipline, 'Todas')}</select></label>
      <label><span>Engenheiro</span><select onchange="checkinSetSummaryFilter('engineer', this.value)">${checkinSelectOptions(engineers, checkinSummaryEngineer, 'Todos')}</select></label>
      <label><span>Empresa</span><select onchange="checkinSetSummaryFilter('company', this.value)">${checkinSelectOptions(companies, checkinSummaryCompany, 'Todas')}</select></label>
      <label><span>Buscar área / atividade</span><input type="search" value="${esc(checkinSummarySearch)}" placeholder="Ex.: CAG 4, tubulação, duto..." oninput="checkinSetSummaryFilter('search', this.value)"></label>
    </section>
    <div id="checkinSummaryResults">
      ${checkinRenderSummaryResults()}
    </div>
  `;
}

function checkinSetSummaryPeriod(mode) {
  const today = checkinToday();
  if (mode === 'thisWeek') {
    const b = checkinWeekBounds(checkinSelectedDate || today);
    checkinSummaryStart = b.start;
    checkinSummaryEnd = b.end;
  } else if (mode === 'prevWeek') {
    const b = checkinWeekBounds(checkinDateOffset(checkinSelectedDate || today, -7));
    checkinSummaryStart = b.start;
    checkinSummaryEnd = b.end;
  } else if (mode === 'thisMonth') {
    const base = today.slice(0, 7);
    const [y, m] = base.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    checkinSummaryStart = `${base}-01`;
    checkinSummaryEnd = `${base}-${String(lastDay).padStart(2, '0')}`;
  } else if (mode === 'all') {
    checkinSummaryStart = '';
    checkinSummaryEnd = '';
  }
  renderCheckIn();
}

function checkinSetSummaryRange(which, value) {
  const clean = String(value || '').trim();
  if (clean && !/^\d{4}-\d{2}-\d{2}$/.test(clean)) return;
  if (which === 'start') checkinSummaryStart = clean;
  else checkinSummaryEnd = clean;
  const resultsEl = document.getElementById('checkinSummaryResults');
  if (resultsEl && checkinActiveTab === 'resumo') {
    resultsEl.innerHTML = checkinRenderSummaryResults();
    if (typeof hydrateIcons === 'function') hydrateIcons();
    return;
  }
  renderCheckIn();
}

function checkinSetSummaryFilter(which, value) {
  checkinSyncFiltersFromDom();
  if (which === 'dh') checkinSummaryDh = value;
  else if (which === 'area') checkinSummaryArea = value;
  else if (which === 'search') checkinSummarySearch = value;
  else if (which === 'discipline') checkinSummaryDiscipline = value;
  else if (which === 'engineer') checkinSummaryEngineer = value;
  else if (which === 'company') checkinSummaryCompany = value;
  else if (which === 'repeatedOnly') checkinSummaryRepeatedOnly = Boolean(value);
  const resultsEl = document.getElementById('checkinSummaryResults');
  if (resultsEl && checkinActiveTab === 'resumo') {
    resultsEl.innerHTML = checkinRenderSummaryResults();
    // Atualiza o select de Área se foi alterado via clique na tabela
    if (which === 'area') {
      const areaSelect = document.querySelector('.checkin-filter-panel select[onchange*="\'area\'"]');
      if (areaSelect) areaSelect.value = checkinSummaryArea;
    }
    if (typeof hydrateIcons === 'function') hydrateIcons();
    return;
  }
  renderCheckIn();
}

function checkinRenderPlanningResults() {
  const searchNorm = checkinNormalizeSearchText(checkinPlanSearch);
  const reports = checkinReports.filter(report => report.workDate >= checkinPlanStart && report.workDate <= checkinPlanEnd
    && checkinEngineerMatchesFilter(report.engineer, checkinPlanEngineerFilter)
    && (!checkinPlanCompanyFilter || (report.contractor === checkinPlanCompanyFilter || (report.activities || []).some(a => a.contractor === checkinPlanCompanyFilter))));

  const rows = reports.flatMap(report =>
    (report.activities || [])
      .filter(activity => !checkinPlanDisciplineFilter || checkinGetActivityDiscipline(report, activity) === checkinPlanDisciplineFilter)
      .filter(activity => !checkinPlanShiftFilter || checkinGetActivityShift(report, activity) === checkinPlanShiftFilter)
      .filter(activity => !checkinPlanCompanyFilter || (activity.contractor ? activity.contractor === checkinPlanCompanyFilter : report.contractor === checkinPlanCompanyFilter))
      .filter(activity => {
        if (!searchNorm) return true;
        const area = checkinExtractAreaLabel(report, activity);
        const hay = checkinNormalizeSearchText([
          area, report.dh, report.engineer, activity.pstItem, activity.scheduleId, activity.location, activity.activity
        ].filter(Boolean).join(' '));
        return hay.includes(searchNorm);
      })
      .map(activity => ({ report, activity }))
  ).sort((a, b) => a.report.workDate.localeCompare(b.report.workDate) || a.report.dh.localeCompare(b.report.dh) || a.report.engineer.localeCompare(b.report.engineer));
  const planned = rows.reduce((sum, item) => sum + checkinActivityOriginalPlannedMeters(item.activity), 0);
  const executed = rows.reduce((sum, item) => sum + checkinParseNumber(item.activity.executedMeters), 0);
  const remaining = Math.max(0, Math.round((planned - executed) * 100) / 100);

  return `<section class="checkin-plan-summary"><strong>${rows.length}</strong> atividade(s) · <strong>${checkinNumber(planned)} m</strong> planejados · <strong style="color:#15803d;">${checkinNumber(executed)} m</strong> executados · <strong style="color:${remaining > 0 ? '#b45309' : '#15803d'};">${checkinNumber(remaining)} m</strong> faltando · ${reports.length} diário(s)</section>
  ${rows.length ? `<article class="checkin-report-card"><div class="checkin-activity-table-wrap"><table class="checkin-activity-table checkin-plan-table"><thead><tr><th>Data / DH</th><th>Engenheiro / empreiteira</th><th>Disciplina / turno</th><th>Item / cronograma</th><th>Local / atividade</th><th>Planejado</th><th>Executado</th><th>Status</th><th>Editar</th></tr></thead><tbody>${rows.map(({ report, activity }) => {
    const shift = checkinGetActivityShift(report, activity);
    const recKey = checkinActivityRecurrenceKey(report.dh, activity) || `${report.dh}|${activity.id}`;
    const currentStatus = checkinResolveMigratedStatus(activity, activity.checkinAt, activity.checkoutAt);
    const unit = activity.unit || 'm';
    return `<tr><td>${checkinFormatDate(report.workDate)}<small>${esc(report.dh)}</small></td><td>${esc(report.engineer)}<small>${esc(checkinGetActivityCompany(report, activity, { onlyWhenStarted: true }) || '—')}</small></td><td><strong>${esc(checkinGetActivityDiscipline(report, activity) || report.discipline || '—')}</strong><small>${shift === 'Noturno' ? '🌙 Noturno' : '☀️ Diurno'}${activity.stage || report.stage ? ` · ${esc(activity.stage || report.stage)}` : ''}</small></td><td><strong>${esc(activity.pstItem || '—')}</strong><small>${esc(activity.scheduleId || unit)}</small></td><td><strong>${esc(activity.location || '—')}</strong><small>${esc(activity.activity || '')}</small></td><td>${checkinNumber(activity.plannedMeters)} ${esc(unit)}</td><td style="color:#15803d;font-weight:700;">${checkinNumber(activity.executedMeters)} ${esc(unit)}</td><td><span class="checkin-status-pill ${currentStatus === 'Concluído' ? 'closed' : currentStatus === 'Iniciado' ? 'running' : currentStatus === 'Parcial' ? 'partial' : currentStatus === 'Suspenso' ? 'suspended' : 'pending'}">${esc(currentStatus)}</span></td><td><button type="button" class="button button-outline compact" onclick="checkinOpenTaskEditor('${esc(recKey)}','${esc(checkinPlanStart)}','${esc(checkinPlanEnd)}')">✏️ Editar</button></td></tr>`;
  }).join('')}</tbody></table></div></article>` : `<section class="checkin-empty"><h2>Nenhum planejamento neste período</h2><p>Importe uma planilha semanal ou ajuste os filtros acima.</p></section>`}`;
}

function checkinRenderPlanning(engineers, dataHalls, disciplines = checkinAllDisciplines(), companies = checkinCompanies()) {
  return `<section class="checkin-filter-panel checkin-plan-filter">
    <label><span>De</span><input type="date" data-checkin-plan-start value="${checkinPlanStart}" oninput="checkinSetPlanRange('start',this.value)" onchange="checkinSetPlanRange('start',this.value)"></label>
    <label><span>Até</span><input type="date" data-checkin-plan-end value="${checkinPlanEnd}" oninput="checkinSetPlanRange('end',this.value)" onchange="checkinSetPlanRange('end',this.value)"></label>
    <label><span>Turno</span><select onchange="checkinSetPlanShiftFilter(this.value)">${checkinShiftSelectOptions(checkinPlanShiftFilter, 'Todos')}</select></label>
    <label><span>Disciplina</span><select onchange="checkinSetPlanDisciplineFilter(this.value)">${checkinSelectOptions(disciplines, checkinPlanDisciplineFilter, 'Todas')}</select></label>
    <label><span>Empresa</span><select onchange="checkinSetPlanCompanyFilter(this.value)">${checkinSelectOptions(companies, checkinPlanCompanyFilter, 'Todas')}</select></label>
    <label><span>Engenheiro</span><select onchange="checkinSetPlanEngineerFilter(this.value)">${checkinSelectOptions(engineers, checkinPlanEngineerFilter, 'Todos')}</select></label>
    <label><span>Buscar tarefa / local / código</span><input type="search" value="${esc(checkinPlanSearch)}" placeholder="Ex.: MAIN RING, CAG 4, 04-RO..." oninput="checkinSetPlanSearch(this.value)"></label>
    ${checkinCanManagePlanning() ? `<button class="button button-outline" onclick="checkinOpenImport()">${icon('upload')} Importar planilha semanal</button>` : ''}
    <button class="button button-outline" onclick="checkinDownloadTemplate()">${icon('download')} Baixar modelo XLSX</button>
  </section>
  <div id="checkinPlanResults">
    ${checkinRenderPlanningResults()}
  </div>`;
}

function checkinSetPlanSearch(value) {
  checkinSyncFiltersFromDom();
  checkinPlanSearch = value;
  const resultsEl = document.getElementById('checkinPlanResults');
  if (resultsEl && checkinActiveTab === 'planejamento') {
    resultsEl.innerHTML = checkinRenderPlanningResults();
    if (typeof hydrateIcons === 'function') hydrateIcons();
    return;
  }
  renderCheckIn();
}

function checkinOpenTaskEditor(recKey, startDate = '', endDate = '') {
  if (!recKey) return;
  const entries = [];
  checkinReports
    .filter(r => (!startDate || r.workDate >= startDate) && (!endDate || r.workDate <= endDate))
    .forEach(report => {
      (report.activities || []).forEach(activity => {
        const key = checkinActivityRecurrenceKey(report.dh, activity) || `${report.dh}|${activity.id}`;
        if (key === recKey) {
          entries.push({ report, activity });
        }
      });
    });

  if (!entries.length) {
    return toast('Nenhum apontamento encontrado para esta tarefa no período.', true);
  }

  entries.sort((a, b) => a.report.workDate.localeCompare(b.report.workDate));
  const sample = entries[0].activity;
  const sampleReport = entries[0].report;
  const area = checkinExtractAreaLabel(sampleReport, sample);
  const titleCode = [sample.pstItem ? `Item ${sample.pstItem}` : '', sample.scheduleId].filter(Boolean).join(' · ');
  const periodLabel = startDate && endDate ? `${checkinFormatDate(startDate)} a ${checkinFormatDate(endDate)}` : 'Todo o período';

  const rowsHtml = entries.map(({ report, activity }, idx) => {
    const unit = activity.unit || 'm';
    const unitOptions = checkinUniqueOptions([...CHECKIN_UNITS, unit].filter(Boolean));
    const currentStatus = checkinResolveMigratedStatus(activity, activity.checkinAt, activity.checkoutAt);
    const isCarry = checkinIsCarryoverActivity(activity);
    return `<tr data-editor-row data-report-id="${esc(report.id)}" data-activity-id="${esc(activity.id)}" data-is-carry="${isCarry ? '1' : '0'}">
      <td><strong>${checkinFormatDate(report.workDate)}</strong><small>${esc(report.dh)} · ${esc(report.engineer)}</small>${isCarry ? '<span class="checkin-carryover-pill">↩️ Saldo</span>' : ''}</td>
      <td><select data-ed-field="unit" class="checkin-unit-select" onchange="checkinUpdateTaskEditorTotals()">${unitOptions.map(u => `<option value="${esc(u)}" ${unit === u ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select></td>
      <td><input type="number" min="0" step="0.1" class="checkin-number-input" data-ed-field="plannedMeters" value="${esc(checkinParseNumber(activity.plannedMeters))}" oninput="checkinUpdateTaskEditorTotals()"></td>
      <td><input type="number" min="0" step="0.1" class="checkin-number-input" data-ed-field="executedMeters" value="${esc(checkinParseNumber(activity.executedMeters))}" oninput="checkinOnTaskEditorExecInput(this)"></td>
      <td><select data-ed-field="status" onchange="checkinOnTaskEditorStatusChange(this)">${CHECKIN_STATUS.map(st => `<option ${currentStatus === st ? 'selected' : ''}>${st}</option>`).join('')}</select></td>
      <td><input type="text" class="checkin-inline-text" style="margin:0;min-width:160px;" data-ed-field="notes" value="${esc(activity.notes || '')}" placeholder="Observação"></td>
    </tr>`;
  }).join('');

  const sampleLevel = sample.level
    || (typeof checkinMapDetectFloor === 'function' ? checkinMapDetectFloor(sampleReport, sample) : 'terreo');
  const sampleDh = sampleReport.dh || '';
  const sampleLocSelectOpts = typeof checkinMapBuildLocationSelectOptions === 'function'
    ? checkinMapBuildLocationSelectOptions(sampleDh, sampleLevel, sample.location || '')
    : `<option value="${esc(sample.location || '')}" selected>${esc(sample.location || '')}</option>`;
  const sampleAxisSelectOpts = typeof checkinMapBuildAxisSelectOptions === 'function'
    ? checkinMapBuildAxisSelectOptions(sampleDh, sample.axis || '')
    : `<option value="${esc(sample.axis || '')}" selected>${esc(sample.axis || '')}</option>`;

  modal(`${modalHead(`Editar tarefa: ${sample.location || area}`, `${titleCode ? `${titleCode} · ` : ''}${sample.activity || 'Tarefa'} · Período: ${periodLabel}`)}
    <form class="checkin-task-editor-form" onsubmit="checkinSaveTaskEditor(event)">
      <div class="modal-body">
        <section class="checkin-task-editor-loc-bar">
          <input type="hidden" name="dh" value="${esc(sampleDh)}">
          <label>
            <span>Nível (Mapa)</span>
            <select name="level" onchange="if(typeof checkinMapSyncCascadeForm==='function')checkinMapSyncCascadeForm(this)">
              <option value="terreo" ${sampleLevel !== 'cobertura' ? 'selected' : ''}>🏢 Térreo (1.00)</option>
              <option value="cobertura" ${sampleLevel === 'cobertura' ? 'selected' : ''}>❄️ Cobertura (3.00)</option>
            </select>
          </label>
          <label>
            <span>Subárea / Local (padrão do projeto — aplica em todos os dias)</span>
            <select name="location" data-prev-value="${esc(sample.location || '')}" onchange="if(typeof checkinMapOnLocationSelectChange==='function')checkinMapOnLocationSelectChange(this)">${sampleLocSelectOpts}</select>
          </label>
          <label>
            <span>Eixo (opcional)</span>
            <select name="axis" data-prev-value="${esc(sample.axis || '')}" onchange="if(typeof checkinMapOnAxisSelectChange==='function')checkinMapOnAxisSelectChange(this)">${sampleAxisSelectOpts}</select>
          </label>
        </section>
        <section class="checkin-metrics" data-task-editor-summary style="margin-bottom:14px;"></section>
        <div class="checkin-activity-table-wrap">
          <table class="checkin-activity-table checkin-plan-table" style="min-width:760px;">
            <thead><tr>
              <th>Data / DH / Eng.</th>
              <th>Un.</th>
              <th>Prev. dia</th>
              <th>Exec. dia</th>
              <th>Status</th>
              <th>Observação</th>
            </tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="button button-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" class="button button-green">Salvar alterações</button>
      </div>
    </form>`, 'modal-large');

  checkinUpdateTaskEditorTotals();
}

function checkinOnTaskEditorExecInput(input) {
  const row = input.closest('[data-editor-row]');
  if (row) {
    const planned = checkinParseNumber(row.querySelector('[data-ed-field="plannedMeters"]')?.value);
    const executed = checkinParseNumber(input.value);
    const statusSel = row.querySelector('[data-ed-field="status"]');
    if (statusSel && planned > 0) {
      if (executed >= planned && ['Não iniciado', 'Iniciado', 'Parcial'].includes(statusSel.value)) {
        statusSel.value = 'Concluído';
      } else if (executed > 0 && executed < planned && ['Não iniciado', 'Iniciado', 'Concluído'].includes(statusSel.value)) {
        statusSel.value = 'Parcial';
      }
    }
  }
  checkinUpdateTaskEditorTotals();
}

function checkinOnTaskEditorStatusChange(select) {
  const row = select.closest('[data-editor-row]');
  if (row && select.value === 'Concluído') {
    const plannedEl = row.querySelector('[data-ed-field="plannedMeters"]');
    const execEl = row.querySelector('[data-ed-field="executedMeters"]');
    const planned = checkinParseNumber(plannedEl?.value);
    const executed = checkinParseNumber(execEl?.value);
    if (planned > 0 && executed < planned && execEl) {
      execEl.value = planned;
    }
  }
  checkinUpdateTaskEditorTotals();
}

function checkinUpdateTaskEditorTotals() {
  const summaryEl = document.querySelector('[data-task-editor-summary]');
  if (!summaryEl) return;
  let totalPlanned = 0;
  let totalExecuted = 0;
  let unit = 'm';
  document.querySelectorAll('[data-editor-row]').forEach(row => {
    const isCarry = row.dataset.isCarry === '1';
    const p = checkinParseNumber(row.querySelector('[data-ed-field="plannedMeters"]')?.value);
    const e = checkinParseNumber(row.querySelector('[data-ed-field="executedMeters"]')?.value);
    const u = row.querySelector('[data-ed-field="unit"]')?.value;
    if (u) unit = u;
    if (!isCarry) totalPlanned += p;
    totalExecuted += e;
  });
  totalPlanned = Math.round(totalPlanned * 100) / 100;
  totalExecuted = Math.round(totalExecuted * 100) / 100;
  const remaining = Math.max(0, Math.round((totalPlanned - totalExecuted) * 100) / 100);
  const excess = totalPlanned > 0 && totalExecuted > totalPlanned ? Math.round((totalExecuted - totalPlanned) * 100) / 100 : 0;
  const pct = totalPlanned > 0 ? Math.round((totalExecuted / totalPlanned) * 100) : (totalExecuted > 0 ? 100 : 0);

  summaryEl.innerHTML = `
    <article><small>TOTAL PROGRAMADO</small><strong>${checkinNumber(totalPlanned)} ${esc(unit)}</strong></article>
    <article><small>TOTAL EXECUTADO</small><strong style="color:${excess > 0 ? '#b45309' : '#15803d'}">${checkinNumber(totalExecuted)} ${esc(unit)}</strong></article>
    <article><small>${excess > 0 ? 'EXCEDENTE (CONFERIR)' : 'FALTA (SALDO)'}</small><strong style="color:${excess > 0 ? '#b91c1c' : remaining > 0 ? '#b45309' : '#15803d'}">${excess > 0 ? `⚠️ +${checkinNumber(excess)} ${esc(unit)}` : `${checkinNumber(remaining)} ${esc(unit)}`}</strong></article>
    <article><small>% AVANÇO</small><strong style="color:${excess > 0 ? '#b91c1c' : pct >= 100 ? '#15803d' : '#0f172a'}">${pct}%</strong></article>
  `;
}

async function checkinSaveTaskEditor(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const rows = [...document.querySelectorAll('[data-editor-row]')];
  if (!rows.length) return closeModal();

  const sharedLevel = form?.querySelector('[name="level"]')?.value || '';
  const sharedLocation = String(form?.querySelector('[name="location"]')?.value || '').trim();
  const sharedAxis = String(form?.querySelector('[name="axis"]')?.value || '').trim();

  const modifiedById = new Map();
  const now = new Date().toISOString();
  let invalidExtraPlanned = false;

  rows.forEach(row => {
    const reportId = row.dataset.reportId;
    const activityId = row.dataset.activityId;
    let report = modifiedById.get(reportId);
    if (!report) {
      const original = checkinGetReport(reportId);
      if (!original) return;
      report = structuredClone(original);
      modifiedById.set(reportId, report);
    }
    const activity = (report.activities || []).find(item => item.id === activityId);
    if (!activity) return;

    if (sharedLevel === 'terreo' || sharedLevel === 'cobertura') {
      activity.level = sharedLevel;
    }
    if (sharedLocation) {
      activity.location = sharedLocation;
      activity.subArea = sharedLocation;
    }
    activity.axis = sharedAxis;

    const newUnit = String(row.querySelector('[data-ed-field="unit"]')?.value || activity.unit || 'm').trim();
    const newPlanned = checkinParseNumber(row.querySelector('[data-ed-field="plannedMeters"]')?.value);
    const newExecuted = checkinParseNumber(row.querySelector('[data-ed-field="executedMeters"]')?.value);
    const newStatus = String(row.querySelector('[data-ed-field="status"]')?.value || activity.status || 'Não iniciado').trim();
    const newNotes = String(row.querySelector('[data-ed-field="notes"]')?.value || '').trim();

    if (newPlanned <= 0 && (newExecuted > 0 || newStatus === 'Concluído' || activity.checkoutAt)) {
      const plannedEl = row.querySelector('[data-ed-field="plannedMeters"]');
      if (plannedEl) {
        plannedEl.classList.add('checkin-problem-needed');
        plannedEl.focus();
      }
      invalidExtraPlanned = true;
      return;
    }

    activity.unit = newUnit;
    activity.plannedMeters = newPlanned;
    const carried = checkinParseNumber(activity.carryoverAddedMeters);
    if (carried > 0 && !checkinIsCarryoverActivity(activity)) {
      activity.basePlannedMeters = Math.max(0, Math.round((newPlanned - carried) * 100) / 100);
    }
    activity.executedMeters = newExecuted;
    activity.status = newStatus;
    activity.notes = newNotes;

    if (newStatus === 'Concluído') {
      if (!activity.checkinAt) activity.checkinAt = now;
      if (!activity.checkoutAt) activity.checkoutAt = now;
    } else if (newStatus === 'Não iniciado') {
      activity.checkinAt = '';
      activity.checkoutAt = '';
    } else if (newStatus === 'Iniciado') {
      activity.checkoutAt = '';
    }
  });

  if (invalidExtraPlanned) {
    return toast('Informe o previsto (> 0) na atividade extra antes de salvar/concluir.', true);
  }

  const toPersistMap = new Map();
  const deletedReportIds = new Set();
  modifiedById.forEach(report => {
    const checkedIn = report.activities.filter(item => item.checkinAt);
    const checkedOut = report.activities.filter(item => item.checkoutAt);
    report.checkinAt = checkedIn.map(item => item.checkinAt).sort()[0] || '';
    report.checkoutAt = report.activities.length && checkedOut.length === report.activities.length
      ? checkedOut.map(item => item.checkoutAt).sort().at(-1) : '';
    report.status = report.checkoutAt ? 'fechado' : report.checkinAt ? 'iniciado' : 'planejado';
    toPersistMap.set(report.id, report);
  });

  // Sincroniza carryover para cada dia alterado em ordem cronológica
  const sortedModified = [...toPersistMap.values()].sort((a, b) => a.workDate.localeCompare(b.workDate));
  sortedModified.forEach(report => {
    const carryResult = checkinSyncCarryoverForReport(report);
    if (carryResult?.nextReport && !toPersistMap.has(carryResult.nextReport.id)) {
      toPersistMap.set(carryResult.nextReport.id, carryResult.nextReport);
    }
    if (carryResult?.deletedReportId && !toPersistMap.has(carryResult.deletedReportId)) {
      deletedReportIds.add(carryResult.deletedReportId);
    }
  });

  const toPersist = [...toPersistMap.values()];
  if (toPersist.length) {
    await checkinPersistReports(toPersist, { silent: false });
  }
  for (const delId of deletedReportIds) {
    await checkinDeleteReportById(delId);
  }
  closeModal();
  renderCheckIn();
}

function checkinSetPlanRange(which, value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(String(value).trim())) return;
  if (which === 'start') checkinPlanStart = String(value).trim();
  else checkinPlanEnd = String(value).trim();
  const resultsEl = document.getElementById('checkinPlanResults');
  if (resultsEl && checkinActiveTab === 'planejamento') {
    resultsEl.innerHTML = checkinRenderPlanningResults();
    if (typeof hydrateIcons === 'function') hydrateIcons();
    return;
  }
  renderCheckIn();
}

function checkinSetPlanEngineerFilter(value) {
  checkinSyncFiltersFromDom();
  checkinPlanEngineerFilter = value;
  const resultsEl = document.getElementById('checkinPlanResults');
  if (resultsEl && checkinActiveTab === 'planejamento') {
    resultsEl.innerHTML = checkinRenderPlanningResults();
    if (typeof hydrateIcons === 'function') hydrateIcons();
    return;
  }
  renderCheckIn();
}

function checkinSetPlanCompanyFilter(value) {
  checkinSyncFiltersFromDom();
  checkinPlanCompanyFilter = value;
  const resultsEl = document.getElementById('checkinPlanResults');
  if (resultsEl && checkinActiveTab === 'planejamento') {
    resultsEl.innerHTML = checkinRenderPlanningResults();
    if (typeof hydrateIcons === 'function') hydrateIcons();
    return;
  }
  renderCheckIn();
}

function checkinSetPlanDisciplineFilter(value) {
  checkinSyncFiltersFromDom();
  checkinPlanDisciplineFilter = value;
  const resultsEl = document.getElementById('checkinPlanResults');
  if (resultsEl && checkinActiveTab === 'planejamento') {
    resultsEl.innerHTML = checkinRenderPlanningResults();
    if (typeof hydrateIcons === 'function') hydrateIcons();
    return;
  }
  renderCheckIn();
}

function checkinSetPlanShiftFilter(value) {
  checkinSyncFiltersFromDom();
  checkinPlanShiftFilter = value;
  const resultsEl = document.getElementById('checkinPlanResults');
  if (resultsEl && checkinActiveTab === 'planejamento') {
    resultsEl.innerHTML = checkinRenderPlanningResults();
    if (typeof hydrateIcons === 'function') hydrateIcons();
    return;
  }
  renderCheckIn();
}

async function checkinUpdateContractor(reportId, company) {
  const report = checkinGetReport(reportId);
  if (!report) return;
  report.contractor = company;
  const metaEl = document.querySelector(`[data-meta-contractor="${CSS.escape(reportId)}"]`);
  if (metaEl) metaEl.textContent = company || '—';
  await checkinPersistReports(report, { silent: true });
  if (checkinCompanyFilter && checkinCompanyFilter !== company) {
    renderCheckIn();
  }
}

async function checkinLoadTestTasks({ silent = false, testDate = checkinToday(), engineer = CHECKIN_TEST_ENGINEER } = {}) {
  const contractor = checkinCompanies()[0] || '';
  const samples = [
    { dh: 'DH 01', discipline: 'Hidráulica', location: 'Sala Elétrica DH 01', activity: 'Teste: montagem de tubulação', unit: 'm', plannedMeters: 12 },
    { dh: 'DH 04', discipline: 'Isolamento', location: 'Sala RMU 4.4', activity: 'Teste: isolamento térmico', unit: 'm²', plannedMeters: 8 },
    { dh: 'DH 07', discipline: 'Duto', location: 'Sala de Máquinas DH 07', activity: 'Teste: instalação de dutos', unit: 'm', plannedMeters: 10 },
    { dh: 'DH 10', discipline: 'Logística', location: 'Sala de Apoio DH 10', activity: 'Teste: recebimento e distribuição de materiais', unit: 'un', plannedMeters: 5 }
  ];
  const changed = [];
  samples.forEach((sample, index) => {
    const id = checkinReportId(testDate, sample.dh, engineer);
    const report = checkinGetReport(id) || checkinCreateReport({
      workDate: testDate, dh: sample.dh, engineer, discipline: sample.discipline,
      stage: 'TESTE', contractor, hcEngineer: engineer, shift: 'Diurno', weather: 'Ensolarado', actualCrew: 1
    });
    const activityId = `${id}-test-room-${String(index + 1).padStart(2, '0')}`;
    if (!report.activities.some(activity => activity.id === activityId)) {
      report.activities.push({
        id: activityId, pstItem: `TESTE-${String(index + 1).padStart(2, '0')}`,
        scheduleId: `TESTE-${sample.dh.replace(' ', '')}-${String(index + 1).padStart(3, '0')}`,
        location: sample.location, activity: sample.activity, discipline: sample.discipline, actualCrew: 1, unit: sample.unit,
        plannedMeters: sample.plannedMeters, executedMeters: 0, status: 'Não iniciado',
        problemCode: '', problemOther: '', notes: 'Dado fictício para teste'
      });
      changed.push(report);
    }
  });
  if (!changed.length) return false;
  await checkinPersistReports(changed, { silent });
  if (!silent) {
    checkinActiveTab = 'planejamento';
    checkinPlanStart = testDate;
    checkinPlanEnd = testDate;
    renderCheckIn();
  }
  return true;
}

async function checkinEnsureTestTasks() {
  const existingTests = checkinReports.filter(report => report.activities.some(activity => String(activity.id || '').includes('-test-room-')));
  const testDate = checkinToday();
  const registeredCompany = checkinCompanies()[0] || '';
  const updates = existingTests.filter(report => (!report.contractor && registeredCompany) || report.activities.some(activity => activity.actualCrew === null || activity.actualCrew === undefined));
  updates.forEach(report => {
    if (!report.contractor && registeredCompany) report.contractor = registeredCompany;
    report.activities.forEach(activity => { if (activity.actualCrew === null || activity.actualCrew === undefined) activity.actualCrew = 1; });
    report.actualCrew = checkinActualCrewTotal(report);
  });
  if (updates.length) await checkinPersistReports(updates, { silent: true });
  await checkinLoadTestTasks({ silent: true, testDate });
}

function checkinOpenImport() {
  if (!checkinCanManagePlanning()) return toast('Somente coordenação pode alterar a agenda enviada aos engenheiros.', true);
  modal(`${modalHead('Importar planejamento semanal', 'Uma linha por atividade. Os registros existentes preservam check-in e executado.')}
    <div class="modal-body checkin-import-body">
      <div class="notice">Importe o modelo semanal ou a planilha de check-out com abas por DH. A data de cada bloco, o responsavel e as atividades programadas serao lidos automaticamente.</div>
      <label class="checkin-upload-box"><span>${icon('upload')} Selecione um arquivo XLSX, XLS ou CSV</span><input type="file" accept=".xlsx,.xls,.csv" onchange="checkinImportWeekly(event)"></label>
      <p>Nas abas por DH, o sistema tambem importa executado, status, codigo do problema e observacoes. Se o responsavel estiver vazio, o diario fica marcado como "Responsavel a definir".</p>
    </div>
    <div class="modal-foot"><button class="button button-outline" onclick="closeModal()">Fechar</button><button class="button button-outline" onclick="checkinDownloadTemplate()">Baixar modelo</button></div>`, 'modal-small');
  if (typeof hydrateIcons === 'function') hydrateIcons();
}

async function checkinDownloadTemplate() {
  if (!window.ExcelJS) return toast('O gerador de planilhas ainda está carregando.', true);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Heating Cooling';
  const sheet = workbook.addWorksheet('PLANEJAMENTO');
  const companies = checkinCompanies();
  const engineers = checkinEngineers();
  const headers = ['Data', 'DH', 'Disciplina', 'Etapa', 'Empreiteira', 'Engenheiro', 'Eng. Responsável HC', 'Supervisor', 'Turno', 'Clima', 'Qtd pessoas', 'Efetivo Hidráulica', 'Efetivo Dutos', 'Efetivo Isolamento', 'Efetivo Logística', 'Item PST', 'ID Cronograma', 'Local', 'Atividade', 'Unidade', 'Previsto Dia'];
  sheet.addRow(headers);
  sheet.addRow([checkinToday(), 'DH 02', 'Hidráulica', 'Corredor Fan Wall B', companies[0] || '', engineers[0] || '', engineers[0] || '', '', 'Diurno', 'Ensolarado', 6, 6, 0, 0, 0, '85', '04-SR-MO-2100', 'CORREDOR SUPERCORE', 'Montagem da tubulação', 'm', 10]);
  sheet.columns = headers.map((header, index) => ({ header, width: [30, 12, 18, 25, 24, 24, 24, 20, 14, 18, 14, 20, 18, 22, 20, 12, 22, 24, 42, 14, 16][index] }));
  sheet.getRow(1).height = 30;
  sheet.getRow(1).eachCell(cell => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF213F91' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = { from: 'A1', to: `U2` };
  const validationLists = [
    ['B2:B500', CHECKIN_DATA_HALLS, 'Selecione um DH entre DH 01 e DH 10.'],
    ['C2:C500', CHECKIN_DISCIPLINES, 'Selecione uma disciplina da lista.'],
    ['I2:I500', CHECKIN_SHIFTS, 'Selecione Diurno ou Noturno.'],
    ['J2:J500', CHECKIN_WEATHER, 'Selecione uma condição climática da lista.'],
    ['T2:T500', CHECKIN_UNITS, 'Selecione uma unidade da lista.']
  ];
  validationLists.forEach(([range, values, error]) => sheet.dataValidations.add(range, {
    type: 'list', allowBlank: true, formulae: [`"${values.join(',')}"`],
    showErrorMessage: true, errorTitle: 'Valor inválido', error
  }));
  if (companies.length || engineers.length) {
    const lists = workbook.addWorksheet('LISTAS');
    companies.forEach((company, index) => { lists.getCell(`A${index + 1}`).value = company; });
    engineers.forEach((engineer, index) => { lists.getCell(`B${index + 1}`).value = engineer; });
    lists.state = 'hidden';
    if (companies.length) workbook.definedNames.add(`LISTAS!$A$1:$A$${companies.length}`, 'EMPRESAS_CADASTRADAS');
    if (engineers.length) workbook.definedNames.add(`LISTAS!$B$1:$B$${engineers.length}`, 'ENGENHEIROS_CADASTRADOS');
    if (companies.length) sheet.dataValidations.add('E2:E500', {
      type: 'list', allowBlank: true, formulae: ['EMPRESAS_CADASTRADAS'],
      showErrorMessage: true, errorTitle: 'Empresa não cadastrada',
      error: 'Selecione uma empresa cadastrada no Efetivo.'
    });
  }
  if (engineers.length) sheet.dataValidations.add('F2:F500', {
    type: 'list', allowBlank: false, formulae: ['ENGENHEIROS_CADASTRADOS'],
    showErrorMessage: true, errorTitle: 'Engenheiro não cadastrado',
    error: 'Selecione um engenheiro cadastrado no Efetivo.'
  });
  const guide = workbook.addWorksheet('INSTRUCOES');
  guide.addRows([
    ['MODELO SEMANAL DE PLANEJAMENTO — CHECK-IN / CHECK-OUT'],
    ['Preencha uma linha por atividade e repita os dados do diário nas linhas correspondentes.'],
    ['Campos obrigatórios: Data, DH, Engenheiro, Atividade e Previsto Dia.'],
    ['DH, Empreiteira, Engenheiro, Disciplina, Turno, Clima e Unidade usam listas suspensas.'],
    ['A lista de empreiteiras vem das empresas cadastradas no Efetivo no momento do download.'],
    ['A lista de engenheiros vem das funções de engenharia cadastradas no Efetivo.'],
    ['Atividade e Local são campos livres: digite o serviço e a sala mesmo quando forem novos.'],
    ['A data aceita AAAA-MM-DD ou DD/MM/AAAA. A quantidade planejada pode usar vírgula decimal.'],
    ['A importação atualiza o planejamento e preserva valores executados, check-in/out e desvios já registrados.']
  ]);
  guide.getColumn(1).width = 120;
  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a'); link.href = url; link.download = 'Modelo_Semanal_Checkin_Checkout.xlsx'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function checkinNormalizeHeader(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function checkinParseDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  if (typeof value === 'number' && window.XLSX?.SSF) {
    const date = XLSX.SSF.parse_date_code(value);
    if (date) return `${date.y}-${String(date.m).padStart(2, '0')}-${String(date.d).padStart(2, '0')}`;
  }
  const text = String(value || '').trim();
  let match = text.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
  if (match) return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  return '';
}

function checkinImportValue(row, indexByHeader, aliases) {
  for (const alias of aliases) {
    const index = indexByHeader.get(checkinNormalizeHeader(alias));
    if (index !== undefined && row[index] !== undefined && String(row[index]).trim() !== '') return row[index];
  }
  return '';
}

function checkinExtractRowDate(row) {
  for (const cell of row) {
    if (cell === undefined || cell === null || cell === '') continue;
    const direct = checkinParseDate(cell);
    if (direct) return direct;
    const text = String(cell);
    let m = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = text.match(/\b(\d{2})[/.\-](\d{2})[/.\-](\d{4})\b/);
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  }
  return '';
}

function checkinReadDhWorkbook(workbook) {
  const sheets = workbook.SheetNames
    .map(name => {
      const cleanName = String(name || '').trim();
      const dhMatch = cleanName.match(/^DH\s*0?(\d{1,2})\b/i);
      if (dhMatch && Number(dhMatch[1]) >= 1 && Number(dhMatch[1]) <= 10) {
        return { name, dh: `DH ${String(Number(dhMatch[1])).padStart(2, '0')}`, areaPrefix: '' };
      }
      const cagMatch = cleanName.match(/^CAG\s*0?(\d{1,2})\b/i);
      if (cagMatch && Number(cagMatch[1]) >= 1 && Number(cagMatch[1]) <= 10) {
        const cagNum = Number(cagMatch[1]);
        return { name, dh: `DH ${String(cagNum).padStart(2, '0')}`, areaPrefix: `CAG ${cagNum}` };
      }
      return null;
    })
    .filter(Boolean)
    .sort((a, b) => Number(Boolean(a.areaPrefix)) - Number(Boolean(b.areaPrefix)));
  if (!sheets.length) return null;

  // Pré-carrega o engenheiro de cada DH para usar como fallback na aba CAG correspondente (ex.: CAG 3 -> DH 03, CAG 4 -> DH 04)
  const dhDefaultEngineers = new Map();
  const dhEngineerByDate = new Map();
  sheets.filter(s => !s.areaPrefix).forEach(s => {
    if (!workbook.Sheets[s.name]) return;
    const dhRows = XLSX.utils.sheet_to_json(workbook.Sheets[s.name], { header: 1, defval: '', raw: true });
    const eng = String(dhRows[2]?.[2] || '').trim();
    if (!checkinIsGenericEngineerName(eng)) {
      dhDefaultEngineers.set(s.dh, eng);
    }
  });

  const grouped = new Map();
  const rejectionReasons = [];
  let rejected = 0;
  let missingEngineers = 0;
  sheets.forEach(({ name, dh, areaPrefix }) => {
    const sheet = workbook.Sheets[name];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
    const rawSheetEng = String(rows[2]?.[2] || '').trim();
    const isGenericEng = checkinIsGenericEngineerName(rawSheetEng);
    const fallbackDhEngineer = areaPrefix ? (dhDefaultEngineers.get(dh) || '') : '';
    let currentBlockEngineer = !isGenericEng
      ? rawSheetEng
      : (fallbackDhEngineer || 'Responsável a definir');
    if (currentBlockEngineer === 'Responsável a definir') missingEngineers += 1;
    let activeDiscipline = '';
    let currentBlockDate = '';
    let currentBlockShift = String(rows[2]?.[10] || '').trim();

    rows.forEach((row, rowIndex) => {
      const metadataCell = [row[12], row[11], row[13], row[14]].find(val => String(val || '').includes('|')) || row[12] || '';
      const metadata = String(metadataCell).split('|');
      const metaDate = checkinParseDate(metadata[0]);
      if (metaDate) currentBlockDate = metaDate;

      const rowJoined = checkinNormalizeHeader(row.filter(cell => cell !== undefined && cell !== null).join(' '));
      const firstCellsJoined = checkinNormalizeHeader([row[0], row[1], row[2]].filter(Boolean).join(' '));

      // Se a linha é um cabeçalho de bloco de data/responsável (sem tarefa na col D)
      if (!String(row[3] || '').trim() || /item\s*pst/.test(firstCellsJoined)) {
        const scannedDate = checkinExtractRowDate(row);
        if (scannedDate) currentBlockDate = scannedDate;
        // Verifica se a linha tem indicação de responsável / engenheiro
        for (let c = 0; c < row.length - 1; c += 1) {
          const labelNorm = checkinNormalizeHeader(row[c]);
          if (/^(?:engenheiro|responsavel|eng\s+responsavel)/.test(labelNorm)) {
            const candidate = String(row[c + 1] || row[c + 2] || '').trim();
            if (!checkinIsGenericEngineerName(candidate)) {
              currentBlockEngineer = candidate;
            }
          }
        }
      }

      const workDate = metaDate || currentBlockDate;
      if (!areaPrefix && !checkinIsGenericEngineerName(currentBlockEngineer)) {
        if (!dhDefaultEngineers.has(dh)) dhDefaultEngineers.set(dh, currentBlockEngineer);
        if (workDate) dhEngineerByDate.set(`${dh}|${workDate}`, currentBlockEngineer);
      }
      const engineer = areaPrefix
        ? (dhEngineerByDate.get(`${dh}|${workDate}`) || (!checkinIsGenericEngineerName(currentBlockEngineer) ? currentBlockEngineer : '') || dhDefaultEngineers.get(dh) || 'Responsável a definir')
        : currentBlockEngineer;

      if (/interferencia/.test(rowJoined)) {
        activeDiscipline = '';
      } else {
        const hasSectionPattern = /atividade.*programad|programad|disciplina|frente/.test(rowJoined) || /^(?:isolamento|dutos?|hidraulica|logistica)\b/.test(firstCellsJoined || rowJoined);
        if (hasSectionPattern && (!row[3] || /atividade.*programad|programad/.test(rowJoined))) {
          const detectedSection = checkinResolveSectionDiscipline(firstCellsJoined) || checkinResolveSectionDiscipline(rowJoined);
          if (detectedSection) activeDiscipline = detectedSection;
        }
      }

      const pstItem = String(row[0] || '').trim();
      const scheduleId = String(row[1] || '').trim();
      const rawLocation = String(row[2] || '').trim();
      const activityText = String(row[3] || '').trim();
      const unit = String(row[4] || '').trim() || 'm';
      const plannedValue = row[5];

      // Ignora cabeçalhos de tabela, linhas de interferência e linhas de cabeçalho de efetivo/clima/empreiteira
      if (
        /^item(?:\s+pst)?$/i.test(pstItem)
        || /^id\s+cronograma$/i.test(scheduleId)
        || /^atividade$/i.test(activityText)
        || checkinIsGarbageActivity({ pstItem, scheduleId, location: rawLocation, activity: activityText, unit })
      ) {
        return;
      }

      const location = areaPrefix
        ? (rawLocation ? (checkinNormalizeHeader(rawLocation).includes(checkinNormalizeHeader(areaPrefix)) ? rawLocation : `${areaPrefix} - ${rawLocation}`) : areaPrefix)
        : rawLocation;
      if (!workDate && !activityText) return;

      const metaDiscipline = checkinResolveSectionDiscipline(metadata[1] || '');
      const fallbackDiscipline = activityText ? checkinGetActivityDiscipline({ discipline: activeDiscipline || metaDiscipline }, {
        pstItem, scheduleId, location, activity: activityText
      }) : '';
      const discipline = String(activeDiscipline || metaDiscipline || fallbackDiscipline || metadata[1] || '').trim();
      if (!activityText) {
        if (!workDate) return;
        const blankReportId = checkinReportId(workDate, dh, engineer);
        const blankReport = grouped.get(blankReportId) || checkinCreateReport({
          workDate, dh, engineer, discipline, hcEngineer: engineer
        });
        if (blankReport.discipline && discipline && blankReport.discipline !== discipline) blankReport.discipline = 'Geral / varias';
        grouped.set(blankReportId, blankReport);
        return;
      }

      const reasons = [];
      if (!workDate) reasons.push('data não identificada no bloco do DH');
      if (plannedValue === '' || plannedValue === undefined || plannedValue === null) reasons.push('Prev. dia vazio');
      if (reasons.length) {
        rejected += 1;
        rejectionReasons.push(`Aba ${name}, linha ${rowIndex + 1}: ${reasons.join('; ')}`);
        return;
      }

      const canonicalEngineer = checkinResolveCanonicalEngineer(engineer);
      const id = checkinReportId(workDate, dh, canonicalEngineer);
      let report = grouped.get(id);
      if (!report) {
        report = checkinCreateReport({
          workDate, dh, engineer: canonicalEngineer, discipline,
          hcEngineer: canonicalEngineer,
          contractor: '',
          shift: currentBlockShift
        });
      }
      if (report.discipline && discipline && report.discipline !== discipline) report.discipline = 'Geral / varias';
      const baseSlug = checkinSlug(scheduleId || pstItem || `${rawLocation}-${activityText}`);
      const activityId = areaPrefix ? `${id}-task-${checkinSlug(areaPrefix)}-${baseSlug}` : `${id}-task-${baseSlug}`;
      const currentStatus = String(row[8] || '').trim();
      const executedValue = row[6];
      const executedMeters = executedValue === '' || executedValue === undefined || executedValue === null
        ? 0 : checkinParseNumber(executedValue);
      const plannedMeters = (plannedValue === '' || plannedValue === undefined || plannedValue === null)
        ? 0 : checkinParseNumber(plannedValue);
      const status = CHECKIN_STATUS.includes(currentStatus)
        ? currentStatus
        : executedMeters > 0 && executedMeters >= plannedMeters ? CHECKIN_STATUS[0]
          : executedMeters > 0 ? CHECKIN_STATUS[1] : CHECKIN_STATUS[2];
      const rawProblem = String(row[9] || '').trim();
      const problemMatch = rawProblem.match(/^\s*(\d{1,2})(?:\s*[-:].*)?$/);
      const problemCode = problemMatch ? problemMatch[1].padStart(2, '0') : rawProblem ? 'OUTRO' : '';
      const activity = {
        id: activityId, pstItem, scheduleId, location, activity: activityText,
        discipline, shift: checkinNormalizeShift(currentBlockShift) || 'Diurno',
        actualCrew: null, unit, plannedMeters, executedMeters, status,
        isExtra: currentStatus === CHECKIN_EXTRA_LEGACY_STATUS,
        problemCode, problemOther: problemCode === 'OUTRO' ? rawProblem : '',
        notes: String(row[10] || '').trim()
      };
      const existingIndex = report.activities.findIndex(item => item.id === activityId);
      if (existingIndex >= 0) report.activities[existingIndex] = activity;
      else report.activities.push(activity);
      grouped.set(id, report);
    });
  });
  return { grouped, rejected, rejectionReasons, missingEngineers };
}

async function checkinImportWeekly(event) {
  if (!checkinCanManagePlanning()) return toast('Somente coordenação pode alterar a agenda enviada aos engenheiros.', true);
  const file = event.target.files?.[0];
  if (!file) return;
  if (!window.XLSX) return toast('A biblioteca de planilhas ainda está carregando.', true);
  try {
    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    const dhImport = checkinReadDhWorkbook(workbook);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = dhImport ? [] : XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
    if (!dhImport && rows.length < 2) throw new Error('A planilha não contém linhas de atividades.');
    const headers = dhImport ? [] : rows[0].map(checkinNormalizeHeader);
    const indexByHeader = new Map(headers.map((header, index) => [header, index]));
    const aliases = {
      date: ['data', 'dia', 'data atividade', 'work date'],
      dh: ['dh', 'data hall'],
      engineer: ['engenheiro', 'engenheiro designado', 'responsavel da atividade'],
      discipline: ['disciplina'], stage: ['etapa'], front: ['frente'], contractor: ['empreiteira', 'empreiteira s', 'contratada'], weather: ['clima', 'clima condicao da frente'],
      hcEngineer: ['eng responsavel hc', 'engenheiro responsavel hc'], supervisor: ['supervisor'], shift: ['turno'],
      teamSize: ['qtd pessoas', 'qtd de pessoas', 'quantidade de pessoas'], hydraulicCrew: ['efetivo hidraulica', 'qtd pessoas hidraulica'], ductCrew: ['efetivo dutos'], isolationCrew: ['efetivo isolamento'], logisticsCrew: ['efetivo logistica'],
      pstItem: ['item pst', 'item'], scheduleId: ['id cronograma', 'cronograma', 'id atividade'], location: ['local', 'localizacao'],
      activity: ['atividade', 'descricao atividade', 'servico'], unit: ['unidade', 'und', 'un'], plannedMeters: ['previsto dia', 'previsto dia m', 'prev dia m', 'prev dia', 'planejado dia', 'planejado dia m', 'metros planejados', 'quantidade planejada']
    };
    const grouped = dhImport?.grouped || new Map();
    const registeredCompanies = checkinCompanies();
    const registeredEngineers = checkinEngineers();
    let rejected = dhImport?.rejected || 0;
    const rejectionReasons = dhImport?.rejectionReasons || [];
    for (let rowIndex = 1; !dhImport && rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex];
      if (!row.some(cell => String(cell).trim())) continue;
      const data = Object.fromEntries(Object.entries(aliases).map(([key, names]) => [key, checkinImportValue(row, indexByHeader, names)]));
      const workDate = checkinParseDate(data.date);
      const dh = checkinNormalizeDataHall(data.dh);
      const engineer = String(data.engineer || data.hcEngineer || '').trim();
      const activityText = String(data.activity || '').trim();
      const contractor = String(data.contractor || '').trim();
      const reasons = [];
      if (!workDate) reasons.push('Data inválida ou vazia');
      if (!dh) reasons.push('DH inválido ou vazio (use DH 01 a DH 10)');
      if (!engineer) reasons.push('Engenheiro vazio');
      else if (!registeredEngineers.includes(engineer)) reasons.push(`Engenheiro "${engineer}" não está cadastrado/ativo`);
      if (!activityText) reasons.push('Atividade vazia');
      if (data.plannedMeters === '') reasons.push('Previsto Dia vazio');
      if (contractor && !registeredCompanies.includes(contractor)) reasons.push(`Empreiteira "${contractor}" não está cadastrada`);
      if (reasons.length) {
        rejected += 1;
        rejectionReasons.push(`Linha ${rowIndex + 1}: ${reasons.join('; ')}`);
        continue;
      }
      const canonicalEng = checkinResolveCanonicalEngineer(engineer);
      const id = checkinReportId(workDate, dh, canonicalEng);
      let report = grouped.get(id);
      if (!report) report = checkinCreateReport({ workDate, dh, engineer: canonicalEng, ...data });
      else {
        for (const key of ['discipline', 'stage', 'front', 'contractor', 'hcEngineer', 'supervisor', 'shift', 'teamSize', 'hydraulicCrew', 'ductCrew', 'isolationCrew', 'logisticsCrew', 'weather']) {
          if (data[key] !== '' && data[key] !== undefined) report[key] = data[key];
        }
      }
      const scheduleId = String(data.scheduleId || '').trim();
      const pstItem = String(data.pstItem || '').trim();
      const activityId = `${id}-task-${checkinSlug(scheduleId || pstItem || `${data.location}-${activityText}`)}`;
      const existing = report.activities.find(item => item.id === activityId);
      const activity = {
        ...(existing || {}), id: activityId, pstItem, scheduleId,
        discipline: String(data.discipline || existing?.discipline || report.discipline || '').trim(),
        shift: checkinNormalizeShift(data.shift || existing?.shift || report.shift) || 'Diurno',
        actualCrew: existing?.actualCrew ?? null,
        location: String(data.location || '').trim(), activity: activityText,
        unit: String(data.unit || 'm').trim(), plannedMeters: checkinParseNumber(data.plannedMeters),
        status: existing?.status || 'Não iniciado', executedMeters: existing?.executedMeters || 0,
        problemCode: existing?.problemCode || '', problemOther: existing?.problemOther || '', notes: existing?.notes || ''
      };
      const activityIndex = report.activities.findIndex(item => item.id === activityId);
      if (activityIndex >= 0) report.activities[activityIndex] = activity;
      else report.activities.push(activity);
      grouped.set(id, report);
    }
    if (!grouped.size) {
      const details = rejectionReasons.slice(0, 3).join(' | ');
      throw new Error(`Nenhuma linha válida. ${details || 'Confira os cabeçalhos do modelo e preencha Data, DH, Engenheiro, Atividade e Previsto Dia.'}`);
    }

    const merged = [];
    grouped.forEach(imported => {
      const current = checkinFindReportForScope(imported.workDate, imported.dh, imported.engineer);
      if (current) {
        if (current.id && current.id !== imported.id) {
          const oldPrefix = `${imported.id}-`;
          imported.id = current.id;
          imported.activities = imported.activities.map(act =>
            String(act.id || '').startsWith(oldPrefix)
              ? { ...act, id: `${current.id}-${String(act.id).slice(oldPrefix.length)}` }
              : act
          );
        }
        const currentActivities = new Map(current.activities.map(activity => [activity.id, activity]));
        imported.activities = imported.activities.map(activity => {
          const saved = currentActivities.get(activity.id);
          if (!saved) return activity;
          const carriedMeters = checkinParseNumber(saved.carryoverAddedMeters);
          const mergedPlanned = carriedMeters > 0
            ? Math.round((checkinParseNumber(activity.plannedMeters) + carriedMeters) * 100) / 100
            : activity.plannedMeters;
          return {
            ...activity,
            plannedMeters: mergedPlanned,
            ...(carriedMeters > 0 ? {
              basePlannedMeters: checkinParseNumber(activity.plannedMeters),
              carryoverAddedMeters: carriedMeters,
              carryoverMergedFromId: saved.carryoverMergedFromId || '',
              carryoverFromDate: saved.carryoverFromDate || '',
              carryoverOriginDate: saved.carryoverOriginDate || ''
            } : {}),
            shift: saved.shift || activity.shift || 'Diurno',
            status: saved.status || activity.status,
            checkinAt: saved.checkinAt || activity.checkinAt || '',
            checkoutAt: saved.checkoutAt || activity.checkoutAt || '',
            contractor: saved.contractor || activity.contractor || '',
            actualCrew: saved.actualCrew ?? activity.actualCrew,
            ptaCount: saved.ptaCount ?? activity.ptaCount,
            forkliftCount: saved.forkliftCount ?? activity.forkliftCount,
            executedMeters: saved.executedMeters ?? activity.executedMeters,
            subItems: Array.isArray(saved.subItems) ? saved.subItems : activity.subItems,
            problemCode: saved.problemCode || activity.problemCode,
            problemOther: saved.problemOther || activity.problemOther,
            notes: saved.notes || activity.notes
          };
        });
        // Atividades extras foram lançadas no diário, não na planilha semanal.
        imported.activities.push(...current.activities.filter(activity =>
          checkinIsExtraActivity(activity) && !imported.activities.some(item => item.id === activity.id)
        ));
        for (const key of ['checkinAt', 'checkoutAt', 'status', 'updatedAt']) imported[key] = current[key] || imported[key];
        imported.actualCrew = Number(current.actualCrew) || imported.actualCrew || 0;
        imported.activities.forEach(activity => {
          const saved = current.activities.find(item => item.id === activity.id);
          if (saved) activity.actualCrew = saved.actualCrew ?? activity.actualCrew;
        });
        imported.actualCrew = checkinActualCrewTotal(imported) || Number(current.actualCrew) || 0;
        imported.actualPtaCount = Number(current.actualPtaCount) || imported.actualPtaCount || 0;
        imported.forkliftCount = Number(current.forkliftCount) || imported.forkliftCount || 0;
        for (const key of ['discipline', 'stage', 'front', 'contractor', 'hcEngineer', 'supervisor', 'shift', 'teamSize', 'hydraulicCrew', 'ductCrew', 'isolationCrew', 'logisticsCrew', 'weather']) {
          if (!imported[key]) imported[key] = current[key];
        }
      }
      merged.push(imported);
    });
    await checkinPersistReports(merged, { silent: true });
    closeModal();
    checkinActiveTab = 'planejamento';
    checkinPlanStart = [...grouped.values()].map(report => report.workDate).sort()[0];
    checkinPlanEnd = [...grouped.values()].map(report => report.workDate).sort().at(-1);
    toast(`${merged.length} diário(s) importado(s), ${merged.reduce((sum, report) => sum + report.activities.length, 0)} atividade(s)${rejected ? ` · ${rejected} linha(s) ignorada(s)` : ''}.`);
    renderCheckIn();
  } catch (error) {
    console.warn('Falha ao importar o planejamento:', error);
    toast(error.message || 'Não foi possível ler a planilha selecionada.', true);
  } finally {
    event.target.value = '';
  }
}

async function checkinOpenStandaloneExtra() {
  checkinSyncFiltersFromDom();
  if (!checkinCompanies().length && typeof workforceReadyPromise !== 'undefined') await workforceReadyPromise;
  if (typeof syncUserApprovalsFromSupabase === 'function') await syncUserApprovalsFromSupabase();
  const engineers = checkinAvailableEngineers();
  const companies = checkinCompanies();
  const defaultShift = checkinShiftFilter || 'Diurno';
  const defaultLevel = (typeof checkinMapState !== 'undefined' && checkinMapState?.floor === 'cobertura') ? 'cobertura' : 'terreo';
  modal(`${modalHead('Planejar atividade extra', 'Registre uma tarefa fora da planilha semanal. Ela ficará identificada com a informação de Atividade Extra e seguirá o fluxo normal de check-in / check-out.')}
    <form class="checkin-manual-form" onsubmit="checkinAddStandaloneExtra(event)">
      <label><span>Data</span><input name="workDate" type="date" required value="${checkinSelectedDate}"></label>
      <label><span>DH</span><select name="dh" required onchange="if(typeof checkinMapSyncCascadeForm==='function')checkinMapSyncCascadeForm(this)">${checkinSelectOptions(CHECKIN_DATA_HALLS, checkinDhFilter || '', 'Selecione')}</select></label>
      <label><span>Nível / Pavimento</span><select name="level" required onchange="if(typeof checkinMapSyncCascadeForm==='function')checkinMapSyncCascadeForm(this)"><option value="terreo" ${defaultLevel !== 'cobertura' ? 'selected' : ''}>🏢 Térreo (1.00)</option><option value="cobertura" ${defaultLevel === 'cobertura' ? 'selected' : ''}>❄️ Cobertura (3.00)</option></select></label>
      <label><span>Subárea / Local</span><select name="location" required onchange="if(typeof checkinMapOnLocationSelectChange==='function')checkinMapOnLocationSelectChange(this)">${typeof checkinMapBuildLocationSelectOptions === 'function' ? checkinMapBuildLocationSelectOptions(checkinDhFilter || '', defaultLevel, '') : '<option value="">Selecione</option>'}</select></label>
      <label><span>Eixo (opcional)</span><select name="axis" onchange="if(typeof checkinMapOnAxisSelectChange==='function')checkinMapOnAxisSelectChange(this)">${typeof checkinMapBuildAxisSelectOptions === 'function' ? checkinMapBuildAxisSelectOptions(checkinDhFilter || '', '') : '<option value="">Eixo (opc.)</option>'}</select></label>
      <label><span>Disciplina</span><select name="discipline" required>${checkinSelectOptions(CHECKIN_DISCIPLINES, checkinDisciplineFilter || '', 'Selecione')}</select></label>
      <label><span>Turno</span><select name="shift" required><option value="Diurno" ${defaultShift === 'Diurno' ? 'selected' : ''}>☀️ Diurno</option><option value="Noturno" ${defaultShift === 'Noturno' ? 'selected' : ''}>🌙 Noturno</option></select></label>
      <label><span>Engenheiro</span><input name="engineer" list="checkinEngineersDatalist" required value="${esc(checkinEngineerFilter || (typeof currentUser !== 'undefined' && currentUser?.name ? currentUser.name : ''))}" placeholder="Selecione ou digite o engenheiro"><datalist id="checkinEngineersDatalist">${engineers.map(eng => `<option value="${esc(eng)}">`).join('')}</datalist></label>
      <label><span>Empreiteira</span><input name="contractor" list="checkinCompaniesDatalist" value="${esc(checkinCompanyFilter || '')}" placeholder="Selecione ou digite a empresa"><datalist id="checkinCompaniesDatalist">${companies.map(comp => `<option value="${esc(comp)}">`).join('')}</datalist></label>
      <label class="wide"><span>Atividade / serviço</span><input name="activity" required placeholder="Descreva o serviço fora do planejamento"></label>
      ${checkinExtraReasonFields()}
      <label><span>Unidade</span><select name="unit">${CHECKIN_UNITS.map((value, index) => `<option value="${value}" ${index === 0 ? 'selected' : ''}>${value}</option>`).join('')}</select></label>
      <label><span>Quantidade prevista no dia</span><input name="plannedMeters" type="number" min="0.1" step="0.1" value="" placeholder="Ex: 10" required></label>
      <div class="modal-foot"><button type="button" class="button button-outline" onclick="closeModal()">Cancelar</button><button class="button button-green" type="submit">Salvar atividade extra</button></div>
    </form>`, 'modal-large');
}

async function checkinAddStandaloneExtra(event) {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget).entries());
  const workDate = checkinParseDate(data.workDate);
  const dh = checkinNormalizeDataHall(data.dh);
  const engineer = checkinResolveCanonicalEngineer(String(data.engineer || '').trim());
  const extraReason = checkinExtraReasonFromForm(data);
  if (!workDate || !dh || !engineer) return toast('Confira a data, o DH e o nome do engenheiro.', true);
  if (checkinParseNumber(data.plannedMeters) <= 0) {
    return toast('Informe a quantidade prevista (> 0) para a atividade extra.', true);
  }
  if (data.extraReasonCode === 'OUTRO' && !String(data.extraReasonOther || '').trim()) {
    return toast('Descreva o motivo quando escolher Outro.', true);
  }
  const sector = checkinExtraSectorFromForm(data.sector);
  const subArea = checkinExtraSubAreaFromForm(data.subArea);
  const selectedShift = checkinNormalizeShift(data.shift) || 'Diurno';
  let report = checkinFindReportForScope(workDate, dh, engineer);
  if (!report) {
    report = checkinCreateReport({
      workDate, dh, engineer, discipline: data.discipline,
      stage: 'Atividade extra', contractor: data.contractor, hcEngineer: engineer,
      shift: selectedShift, weather: data.weather || ''
    });
  } else {
    if (selectedShift && !report.shift) report.shift = selectedShift;
    if (data.weather && !report.weather) report.weather = data.weather;
    if (data.contractor && !report.contractor) report.contractor = data.contractor;
  }
  const taskId = `${report.id}-extra-${Date.now().toString(36)}`;
  const selectedLevel = data.level === 'cobertura' ? 'cobertura' : 'terreo';
  const cleanLocation = checkinComposeExtraLocation(data.location, subArea, sector);
  const newActivity = {
    id: taskId, pstItem: '', scheduleId: '', location: cleanLocation,
    level: selectedLevel,
    axis: String(data.axis || '').trim(),
    sector: sector?.id || '', sectorName: sector?.name || '', subArea: subArea?.name || cleanLocation, discipline: data.discipline,
    shift: selectedShift,
    contractor: String(data.contractor || report.contractor || '').trim(),
    actualCrew: null,
    activity: String(data.activity || '').trim(), unit: String(data.unit || 'm').trim() || 'm',
    plannedMeters: checkinParseNumber(data.plannedMeters), executedMeters: 0,
    isExtra: true,
    status: 'Não iniciado',
    problemCode: data.extraReasonCode || '', problemOther: String(data.extraReasonOther || '').trim(), notes: extraReason
  };
  report.activities.push(newActivity);
  report.checkoutAt = '';
  report.status = report.activities.some(item => item.checkinAt) ? 'iniciado' : 'planejado';
  await checkinPersistReports(report, { silent: true });
  closeModal();
  checkinSelectedDate = workDate;
  checkinEnsureActivityVisibleInDailyFilters(report, newActivity);
  checkinActiveTab = 'diario';
  toast('Atividade extra adicionada ao diário. Registre a entrada para iniciar.');
  renderCheckIn();
}

async function checkinOpenManualActivity(reportId = '', isExtra = false) {
  if (!isExtra) return toast('A agenda enviada é somente leitura. Cadastre tarefas pelo modelo semanal.', true);
  const current = checkinCaptureReport(reportId) || checkinGetReport(reportId);
  if (!current) return toast('Diário não encontrado. Atualize a página e tente novamente.', true);
  await checkinPersistReports(current, { silent: true });
  const date = current.workDate;
  const engineers = checkinAvailableEngineers();
  const companies = checkinCompanies();
  const defaultShift = checkinShiftFilter || checkinNormalizeShift(current.shift) || 'Diurno';
  const defaultLevel = /cobertura|rooftop|cag|chiller/i.test(String(current.stage || ''))
    || (typeof checkinMapState !== 'undefined' && checkinMapState?.floor === 'cobertura')
    ? 'cobertura'
    : 'terreo';
  modal(`${modalHead('Adicionar atividade extra', current.checkoutAt ? 'O diário fechado será reaberto para registrar esta atividade.' : 'Registre a atividade extra neste diário. Ela ficará identificada como Extra e seguirá o fluxo normal de check-in.')}
    <form class="checkin-manual-form" onsubmit="checkinAddManualActivity(event)">
      <input type="hidden" name="reportId" value="${esc(current.id)}">
      <input type="hidden" name="taskType" value="extra">
      <label><span>Data</span><input name="workDate" type="date" required value="${date}" readonly></label>
      <label><span>DH</span><select name="dh" required onchange="if(typeof checkinMapSyncCascadeForm==='function')checkinMapSyncCascadeForm(this)">${checkinSelectOptions(CHECKIN_DATA_HALLS, current.dh, 'Selecione')}</select></label>
      <label><span>Nível / Pavimento</span><select name="level" required onchange="if(typeof checkinMapSyncCascadeForm==='function')checkinMapSyncCascadeForm(this)"><option value="terreo" ${defaultLevel !== 'cobertura' ? 'selected' : ''}>🏢 Térreo (1.00)</option><option value="cobertura" ${defaultLevel === 'cobertura' ? 'selected' : ''}>❄️ Cobertura (3.00)</option></select></label>
      <label><span>Subárea / Local</span><select name="location" required onchange="if(typeof checkinMapOnLocationSelectChange==='function')checkinMapOnLocationSelectChange(this)">${typeof checkinMapBuildLocationSelectOptions === 'function' ? checkinMapBuildLocationSelectOptions(current.dh, defaultLevel, '') : '<option value="">Selecione</option>'}</select></label>
      <label><span>Eixo (opcional)</span><select name="axis" onchange="if(typeof checkinMapOnAxisSelectChange==='function')checkinMapOnAxisSelectChange(this)">${typeof checkinMapBuildAxisSelectOptions === 'function' ? checkinMapBuildAxisSelectOptions(current.dh, '') : '<option value="">Eixo (opc.)</option>'}</select></label>
      <label><span>Disciplina</span><select name="discipline" required>${checkinSelectOptions(CHECKIN_DISCIPLINES, CHECKIN_DISCIPLINES.includes(current.discipline) ? current.discipline : 'Duto', 'Selecione')}</select></label>
      <label><span>Turno</span><select name="shift" required><option value="Diurno" ${defaultShift === 'Diurno' ? 'selected' : ''}>☀️ Diurno</option><option value="Noturno" ${defaultShift === 'Noturno' ? 'selected' : ''}>🌙 Noturno</option></select></label>
      <label><span>Engenheiro</span><input name="engineer" list="checkinManualEngineersList" required value="${esc(current.engineer)}"><datalist id="checkinManualEngineersList">${engineers.map(eng => `<option value="${esc(eng)}">`).join('')}</datalist></label>
      <label><span>Empreiteira</span><input name="contractor" list="checkinManualCompaniesList" value="${esc(current.contractor || '')}" placeholder="Empresa"><datalist id="checkinManualCompaniesList">${companies.map(comp => `<option value="${esc(comp)}">`).join('')}</datalist></label>
      <label class="wide"><span>Atividade / serviço (texto livre)</span><input name="activity" required placeholder="Digite a descrição da atividade extra"></label>
      ${checkinExtraReasonFields()}
      <label><span>Unidade</span><select name="unit">${CHECKIN_UNITS.map((value, index) => `<option value="${value}" ${index === 0 ? 'selected' : ''}>${value}</option>`).join('')}</select></label>
      <label><span>Quantidade prevista no dia</span><input name="plannedMeters" type="number" min="0.1" step="0.1" value="" placeholder="Ex: 10" required></label>
      <div class="modal-foot"><button type="button" class="button button-outline" onclick="closeModal()">Cancelar</button><button class="button button-green" type="submit">Salvar atividade extra</button></div>
    </form>`, 'modal-large');
}

async function checkinAddManualActivity(event) {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget).entries());
  if (data.taskType !== 'extra') return toast('Tarefas programadas devem ser incluídas pela coordenação na agenda.', true);
  const sourceReport = checkinGetReport(data.reportId);
  if (!sourceReport) return toast('Diário não encontrado. Atualize a página e tente novamente.', true);
  if (checkinParseNumber(data.plannedMeters) <= 0) {
    return toast('Informe a quantidade prevista (> 0) para a atividade extra.', true);
  }
  if (data.extraReasonCode === 'OUTRO' && !String(data.extraReasonOther || '').trim()) {
    return toast('Descreva o motivo quando escolher Outro.', true);
  }
  const extraReason = checkinExtraReasonFromForm(data);
  const date = sourceReport.workDate;
  const dh = checkinNormalizeDataHall(data.dh);
  const engineer = checkinResolveCanonicalEngineer(String(data.engineer || '').trim());
  if (!dh || !engineer) return toast('Selecione um DH e informe o engenheiro.', true);
  const sector = checkinExtraSectorFromForm(data.sector);
  const subArea = checkinExtraSubAreaFromForm(data.subArea);
  const selectedShift = checkinNormalizeShift(data.shift) || 'Diurno';
  let report = (dh === sourceReport.dh && checkinEngineerMatchesFilter(sourceReport.engineer, engineer))
    ? sourceReport
    : checkinFindReportForScope(date, dh, engineer);
  if (!report) {
    report = checkinCreateReport({
      workDate: date, dh, engineer, discipline: data.discipline || sourceReport.discipline,
      stage: sourceReport.stage, contractor: data.contractor || sourceReport.contractor,
      hcEngineer: sourceReport.hcEngineer || engineer, supervisor: sourceReport.supervisor,
      shift: selectedShift || sourceReport.shift, weather: sourceReport.weather
    });
  }
  const taskId = `${report.id}-extra-${Date.now().toString(36)}`;
  const selectedLevel = data.level === 'cobertura' ? 'cobertura' : 'terreo';
  const cleanLocation = checkinComposeExtraLocation(data.location, subArea, sector);
  const newActivity = {
    id: taskId, pstItem: '', scheduleId: '',
    sector: sector?.id || '', sectorName: sector?.name || '', subArea: subArea?.name || cleanLocation,
    discipline: String(data.discipline || report.discipline || '').trim(),
    shift: selectedShift,
    contractor: String(data.contractor || report.contractor || '').trim(),
    actualCrew: null,
    level: selectedLevel,
    location: cleanLocation, axis: String(data.axis || '').trim(), activity: data.activity.trim(), unit: data.unit.trim() || 'm',
    plannedMeters: checkinParseNumber(data.plannedMeters), executedMeters: 0,
    isExtra: data.taskType === 'extra',
    status: 'Não iniciado',
    problemCode: data.extraReasonCode || '', problemOther: String(data.extraReasonOther || '').trim(), notes: extraReason
  };
  report.activities.push(newActivity);
  report.checkoutAt = '';
  report.status = report.activities.some(item => item.checkinAt) ? 'iniciado' : 'planejado';
  await checkinPersistReports(report, { silent: true });
  closeModal();
  checkinSelectedDate = date;
  checkinEnsureActivityVisibleInDailyFilters(report, newActivity);
  checkinActiveTab = 'diario';
  toast('Atividade extra adicionada ao diário. Registre a entrada para iniciar.');
  renderCheckIn();
}

function checkinCleanupCarryoversFromDeleted(sourceReport, deletedActivities) {
  if (!sourceReport || !Array.isArray(deletedActivities) || !deletedActivities.length) {
    return { updatedReports: [], deletedReportIds: [] };
  }
  const deletedIds = new Set(deletedActivities.map(a => a?.id).filter(Boolean));
  const deletedGroupKeys = new Set(
    deletedActivities.map(a => checkinCarryoverGroupKey(sourceReport, a)).filter(Boolean)
  );
  const updatedReports = [];
  const deletedReportIds = [];

  checkinReports
    .filter(fut =>
      fut.id !== sourceReport.id
      && fut.dh === sourceReport.dh
      && fut.workDate > sourceReport.workDate
    )
    .forEach(futReport => {
      const cloned = structuredClone(futReport);
      let changed = false;
      const kept = [];
      (cloned.activities || []).forEach(item => {
        const isCarry = checkinIsCarryoverActivity(item);
        const itemSrcIds = Array.isArray(item.carryoverSourceIds) ? item.carryoverSourceIds : [];
        const matchesId = deletedIds.has(item.carryoverSourceId)
          || deletedIds.has(item.carryoverMergedFromId)
          || itemSrcIds.some(id => deletedIds.has(id));
        const matchesGroup = Boolean(
          (isCarry || checkinParseNumber(item.carryoverAddedMeters) > 0)
          && deletedGroupKeys.has(checkinCarryoverGroupKey(cloned, item))
        );
        if (!matchesId && !matchesGroup) {
          kept.push(item);
          return;
        }
        const untouched = !item.checkinAt && !item.checkoutAt && !checkinParseNumber(item.executedMeters);
        if (isCarry && untouched) {
          changed = true;
          return;
        }
        if (!isCarry && checkinParseNumber(item.carryoverAddedMeters) > 0) {
          const basePlanned = (item.basePlannedMeters !== undefined && item.basePlannedMeters !== null)
            ? checkinParseNumber(item.basePlannedMeters)
            : Math.max(0, Math.round((checkinParseNumber(item.plannedMeters) - checkinParseNumber(item.carryoverAddedMeters)) * 100) / 100);
          item.plannedMeters = basePlanned;
          delete item.basePlannedMeters;
          delete item.carryoverAddedMeters;
          delete item.carryoverMergedFromId;
          delete item.carryoverSourceIds;
          delete item.carryoverSourceDates;
          delete item.carryoverFromDate;
          delete item.carryoverOriginDate;
          changed = true;
        }
        kept.push(item);
      });
      if (!changed) return;
      if (!kept.length) {
        deletedReportIds.push(cloned.id);
        return;
      }
      cloned.activities = kept;
      cloned.actualCrew = checkinActualCrewTotal(cloned);
      cloned.actualPtaCount = checkinActualPtaTotal(cloned);
      cloned.forkliftCount = checkinActualForkliftTotal(cloned);
      cloned.contractor = checkinUniqueContractors(kept.map(a => a.contractor)).join(', ');
      const checkedIn = kept.filter(a => a.checkinAt);
      const checkedOut = kept.filter(a => a.checkoutAt);
      cloned.checkinAt = checkedIn.map(a => a.checkinAt).sort()[0] || '';
      cloned.checkoutAt = checkedOut.length === kept.length ? checkedOut.map(a => a.checkoutAt).sort().at(-1) : '';
      cloned.status = cloned.checkoutAt ? 'fechado' : cloned.checkinAt ? 'iniciado' : 'planejado';
      updatedReports.push(cloned);
    });

  return { updatedReports, deletedReportIds };
}

async function checkinDeleteActivity(reportId, activityId) {
  if (!checkinCanDeletePlanning()) return toast('Somente o perfil Master pode excluir atividades do planejamento.', true);
  const report = checkinGetReport(reportId);
  if (!report) return;
  const activity = report.activities.find(item => item.id === activityId);
  const deleteReportToo = report.activities.length === 1;
  const warning = deleteReportToo ? ' Esta e a ultima atividade; excluir tambem apagara o diario e os registros de check-in/check-out.' : '';
  if (!activity || !confirm(`Excluir a atividade "${activity.activity || activity.pstItem || 'sem descricao'}" do diario de ${report.engineer} em ${checkinFormatDate(report.workDate)}?${warning}`)) return;
  const hasCarryoverSource = checkinIsCarryoverActivity(activity) || checkinParseNumber(activity.carryoverAddedMeters) > 0;
  const dismissedSourceReports = hasCarryoverSource
    ? checkinMarkCarryoverDismissedInSources(report, activity)
    : [];
  const futureCleanup = checkinCleanupCarryoversFromDeleted(report, [activity]);
  const remainingActivities = report.activities.filter(item => item.id !== activityId);
  if (!remainingActivities.length) {
    if (typeof supabaseRestRequest === 'function' && navigator.onLine === false) {
      return toast('Conecte-se a internet para excluir este planejamento compartilhado.', true);
    }
    try {
      if (typeof supabaseRestRequest === 'function') {
        const deleted = await supabaseRestRequest(`${CHECKIN_TABLE}?id=eq.${encodeURIComponent(reportId)}&select=id`, {
          method: 'DELETE', queueOffline: false, headers: { Prefer: 'return=representation' }
        });
        if (Array.isArray(deleted) && !deleted.some(item => item.id === reportId)) throw new Error('Nenhum diario foi removido do banco.');
      }
      checkinReports = checkinReports.filter(item => item.id !== reportId);
      checkinSaveLocal();
      const extraToPersist = [...dismissedSourceReports, ...futureCleanup.updatedReports];
      if (extraToPersist.length) {
        await checkinPersistReports(extraToPersist, { silent: true });
      }
      for (const delId of futureCleanup.deletedReportIds) {
        await checkinDeleteReportById(delId);
      }
    } catch (error) {
      console.warn('Falha ao excluir o planejamento compartilhado:', error);
      return toast('A atividade nao foi excluida do banco. Verifique a conexao e tente novamente.', true);
    }
  } else {
    report.activities = remainingActivities;
    report.actualCrew = checkinActualCrewTotal(report);
    report.actualPtaCount = checkinActualPtaTotal(report);
    report.forkliftCount = checkinActualForkliftTotal(report);
    report.contractor = checkinUniqueContractors(remainingActivities.map(a => a.contractor)).join(', ');
    const checkedIn = remainingActivities.filter(a => a.checkinAt);
    const checkedOut = remainingActivities.filter(a => a.checkoutAt);
    report.checkinAt = checkedIn.map(a => a.checkinAt).sort()[0] || '';
    report.checkoutAt = checkedOut.length === remainingActivities.length ? checkedOut.map(a => a.checkoutAt).sort().at(-1) : '';
    report.status = report.checkoutAt ? 'fechado' : report.checkinAt ? 'iniciado' : 'planejado';
    const toSave = [report, ...dismissedSourceReports, ...futureCleanup.updatedReports];
    const synced = await checkinPersistReports(toSave, { silent: true });
    for (const delId of futureCleanup.deletedReportIds) {
      await checkinDeleteReportById(delId);
    }
    if (!synced) {
      toast('Atividade removida neste aparelho; sincronizacao com o banco pendente.', true);
      renderCheckIn();
      return;
    }
  }
  toast('Atividade removida do planejamento.');
  renderCheckIn();
}

async function checkinDeleteReport(reportId) {
  if (!checkinCanDeletePlanning()) return toast('Somente o perfil Master pode apagar o diario.', true);
  const report = checkinGetReport(reportId);
  if (!report) return;
  const message = `Apagar todo o planejamento e o diário de ${report.engineer} (${report.dh}) em ${checkinFormatDate(report.workDate)}? Esta ação também remove os registros de check-in, check-out, atividades executadas e observações.`;
  if (!confirm(message)) return;
  if (typeof supabaseRestRequest === 'function' && navigator.onLine === false) {
    return toast('Conecte-se à internet para apagar o diário compartilhado.', true);
  }
  const dismissedByReportId = new Map();
  (report.activities || []).forEach(activity => {
    if (!checkinIsCarryoverActivity(activity) && !(checkinParseNumber(activity.carryoverAddedMeters) > 0)) return;
    checkinMarkCarryoverDismissedInSources(report, activity).forEach(updatedSrc => {
      const existing = dismissedByReportId.get(updatedSrc.id);
      if (!existing) {
        dismissedByReportId.set(updatedSrc.id, updatedSrc);
      } else {
        (updatedSrc.activities || []).forEach(srcAct => {
          if (!srcAct.carryoverDismissed) return;
          const targetAct = (existing.activities || []).find(a => a.id === srcAct.id);
          if (targetAct) targetAct.carryoverDismissed = true;
        });
      }
    });
  });
  const dismissedSourceReports = [...dismissedByReportId.values()];
  const futureCleanup = checkinCleanupCarryoversFromDeleted(report, report.activities || []);
  try {
    if (typeof supabaseRestRequest === 'function') {
      const deleted = await supabaseRestRequest(`${CHECKIN_TABLE}?id=eq.${encodeURIComponent(reportId)}&select=id`, { method: 'DELETE', queueOffline: false, headers: { Prefer: 'return=representation' } });
      if (Array.isArray(deleted) && !deleted.some(item => item.id === reportId)) throw new Error('Nenhum di?rio foi removido. Confirme a permissao DELETE da tabela daily_work_reports.');
    }
    checkinReports = checkinReports.filter(item => item.id !== reportId);
    checkinSaveLocal();
    const extraToPersist = [...dismissedSourceReports, ...futureCleanup.updatedReports];
    if (extraToPersist.length) {
      await checkinPersistReports(extraToPersist, { silent: true });
    }
    for (const delId of futureCleanup.deletedReportIds) {
      await checkinDeleteReportById(delId);
    }
    toast('Planejamento e diário apagados.');
    renderCheckIn();
  } catch (error) {
    console.warn('Falha ao apagar diÃ¡rio compartilhado:', error);
    toast('NÃ£o foi possÃ­vel apagar o diÃ¡rio compartilhado. Tente novamente.', true);
  }
}

function checkinCurveActivityDiscipline(report, activity) {
  return checkinGetActivityDiscipline(report, activity);
}

function checkinActivityBucket(activity) {
  const status = checkinResolveMigratedStatus(activity, activity?.checkinAt, activity?.checkoutAt);
  const planned = checkinParseNumber(activity?.plannedMeters);
  const executed = checkinParseNumber(activity?.executedMeters);
  if (status === 'Concluído') return 'completed';
  if (status === 'Parcial') return 'partial';
  if (status === 'Iniciado') {
    if (planned > 0 && executed >= planned) return 'completed';
    if (executed > 0) return 'partial';
    return 'inProgress';
  }
  if (status === 'Suspenso' || status === 'Não iniciado') return 'notStarted';
  // Caso sem status definido, usa a proporção executada
  if (planned > 0 && executed >= planned) return 'completed';
  if (executed > 0) return 'partial';
  return 'notStarted';
}

function checkinActivityTaskProgress(activity) {
  if (!activity) return { isExtra: false, isCarryover: false, plannedTask: 0, executedTask: 0, progressPct: 0 };
  const isExtra = checkinIsExtraActivity(activity);
  const isCarryover = checkinIsCarryoverActivity(activity);
  const planned = checkinParseNumber(activity.plannedMeters);
  const executed = checkinParseNumber(activity.executedMeters);
  const status = checkinResolveMigratedStatus(activity, activity.checkinAt, activity.checkoutAt);
  const taskDenominator = isCarryover
    ? (checkinParseNumber(activity.carryoverOriginalPlanned) || planned)
    : planned;

  let executedTask = 0;
  if (taskDenominator > 0) {
    if (executed > 0) {
      // Limita o avanço físico da tarefa a 1,0 (100%) para que excedentes não mascarem outras tarefas atrasadas
      executedTask = Math.min(1, executed / taskDenominator);
    } else if (status === 'Concluído' && !isCarryover) {
      executedTask = 1;
    }
  } else {
    if (status === 'Concluído' || executed > 0) {
      executedTask = 1;
    } else if (status === 'Parcial') {
      executedTask = 0.5;
    }
  }

  return {
    isExtra,
    isCarryover,
    plannedTask: (isExtra || isCarryover) ? 0 : 1,
    executedTask,
    progressPct: executedTask * 100
  };
}

function checkinIsActivityCompleted(activity) {
  return checkinActivityBucket(activity) === 'completed';
}

function checkinIsActivityDeviation(activity) {
  const bucket = checkinActivityBucket(activity);
  const planned = checkinParseNumber(activity.plannedMeters);
  const executed = checkinParseNumber(activity.executedMeters);
  const isExtra = checkinIsExtraActivity(activity);
  if (activity.problemCode && !isExtra) return true;
  if (isExtra) return bucket !== 'completed' && Boolean(activity.problemCode);
  if (bucket !== 'completed') return true;
  if (planned > 0 && executed < planned) return true;
  return false;
}

function checkinRenderCurveResults() {
  const locationSearchNorm = checkinNormalizeSearchText(checkinCurveLocationSearch);
  const reports = checkinReports.filter(report =>
    report.workDate >= checkinCurveStart && report.workDate <= checkinCurveEnd
    && checkinEngineerMatchesFilter(report.engineer, checkinCurveEngineer)
    && (!checkinCurveDh || report.dh === checkinCurveDh)
    && (!checkinCurveWeekday || String(new Date(`${report.workDate}T12:00:00`).getDay()) === checkinCurveWeekday)
  );

  const matchedActivities = [];
  const byDate = new Map();
  reports.forEach(report => {
    const row = byDate.get(report.workDate) || { plannedTasks: 0, completedTasks: 0, deviationTasks: 0, plannedMeters: 0, executedMeters: 0 };
    (report.activities || []).forEach(activity => {
      const actDiscipline = checkinCurveActivityDiscipline(report, activity) || 'Sem disciplina';
      const actShift = checkinGetActivityShift(report, activity);
      const actCompany = checkinGetActivityCompany(report, activity, { onlyWhenStarted: true });
      const actArea = checkinExtractAreaLabel(report, activity);
      const actLocation = checkinExtractLocationLabel(report, activity);
      if (checkinCurveDiscipline && actDiscipline !== checkinCurveDiscipline) return;
      if (checkinCurveShift && actShift !== checkinCurveShift) return;
      if (checkinCurveCompany && actCompany !== checkinCurveCompany) return;
      if (checkinCurveArea && actArea !== checkinCurveArea) return;
      if (locationSearchNorm) {
        const locHaystack = checkinNormalizeSearchText([actArea, report.dh, actLocation, activity.activity].filter(Boolean).join(' '));
        if (!locHaystack.includes(locationSearchNorm)) return;
      }

      const plannedM = checkinParseNumber(activity.plannedMeters);
      const origPlannedM = checkinActivityOriginalPlannedMeters(activity);
      const executedM = checkinParseNumber(activity.executedMeters);
      if (activity.carryoverDismissed && executedM === 0 && !activity.checkinAt && !activity.checkoutAt) return;
      const isCompleted = checkinIsActivityCompleted(activity);
      const isDeviation = checkinIsActivityDeviation(activity);
      const { isExtra, isCarryover, plannedTask, executedTask, progressPct } = checkinActivityTaskProgress(activity);

      row.plannedTasks += plannedTask;
      row.completedTasks += executedTask;
      if (isDeviation) row.deviationTasks += 1;
      row.plannedMeters += isExtra ? 0 : origPlannedM;
      row.executedMeters += executedM;

      matchedActivities.push({
        report,
        activity,
        area: actArea,
        location: actLocation,
        discipline: actDiscipline,
        shift: actShift,
        company: actCompany,
        isExtra,
        isCarryover,
        plannedTask,
        executedTask,
        progressPct,
        plannedM,
        origPlannedM,
        executedM,
        diffM: executedM - (isExtra ? 0 : origPlannedM),
        isCompleted,
        isDeviation
      });
    });
    byDate.set(report.workDate, row);
  });

  const isTasksMetric = checkinCurveMetric === 'tasks';
  const dates = [];
  if (checkinCurveStart && checkinCurveEnd && checkinCurveEnd >= checkinCurveStart) {
    for (let date = checkinCurveStart; date <= checkinCurveEnd; date = checkinDateOffset(date, 1)) dates.push(date);
  }
  let cumulativePlanned = 0;
  let cumulativeExecuted = 0;
  const points = dates.map(date => {
    const daily = byDate.get(date) || { plannedTasks: 0, completedTasks: 0, plannedMeters: 0, executedMeters: 0 };
    cumulativePlanned += isTasksMetric ? daily.plannedTasks : daily.plannedMeters;
    cumulativeExecuted += isTasksMetric ? daily.completedTasks : daily.executedMeters;
    return { date, planned: cumulativePlanned, executed: cumulativeExecuted };
  });

  const maxValue = Math.max(1, ...points.map(point => Math.max(point.planned, point.executed)));
  const tickDigits = isTasksMetric && maxValue < 10 ? 1 : 0;
  const width = 900, height = 310, left = 54, right = 22, top = 20, bottom = 48;
  const chartWidth = width - left - right, chartHeight = height - top - bottom;
  const x = index => left + (points.length <= 1 ? chartWidth / 2 : index * chartWidth / (points.length - 1));
  const y = value => top + chartHeight - value / maxValue * chartHeight;
  const dateLabelCount = Math.min(8, points.length);
  const dateLabelIndices = new Set(Array.from({ length: dateLabelCount }, (_, index) =>
    dateLabelCount <= 1 ? 0 : Math.round(index * (points.length - 1) / (dateLabelCount - 1))
  ));
  const pathFor = key => points.map((point, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(point[key]).toFixed(1)}`).join(' ');
  const ticks = [0, maxValue / 2, maxValue];

  // Agrupamento consolidado por Tarefa (soma todos os dias em que a mesma tarefa apareceu no período)
  const taskGroupMap = new Map();
  matchedActivities.forEach(item => {
    const recKey = checkinActivityRecurrenceKey(item.report.dh, item.activity) || `${item.report.dh}|${item.activity.id}`;
    const entry = taskGroupMap.get(recKey) || {
      key: recKey,
      area: item.area,
      dh: item.report.dh,
      location: item.location,
      discipline: item.discipline,
      pstItem: item.activity.pstItem || '',
      scheduleId: item.activity.scheduleId || '',
      activityText: item.activity.activity || '',
      isExtra: item.isExtra,
      unit: item.activity.unit || 'm',
      engineers: new Set(),
      days: new Map(),
      items: [],
      plannedTasks: 0,
      rawExecutedTasks: 0,
      plannedM: 0,
      executedM: 0
    };
    entry.items.push(item);
    entry.plannedTasks += item.plannedTask;
    entry.rawExecutedTasks += item.executedTask;
    if (item.report.engineer) entry.engineers.add(item.report.engineer);
    if (!entry.pstItem && item.activity.pstItem) entry.pstItem = item.activity.pstItem;
    if (!entry.scheduleId && item.activity.scheduleId) entry.scheduleId = item.activity.scheduleId;
    if (!entry.activityText && item.activity.activity) entry.activityText = item.activity.activity;
    if (Array.isArray(item.activity.subItems) && item.activity.subItems.length) entry.subItems = item.activity.subItems;
    const origP = item.isExtra ? checkinParseNumber(item.activity.plannedMeters) : item.origPlannedM;
    entry.plannedM = Math.round((entry.plannedM + origP) * 100) / 100;
    entry.executedM = Math.round((entry.executedM + item.executedM) * 100) / 100;
    const dRow = entry.days.get(item.report.workDate) || { date: item.report.workDate, planned: 0, executed: 0, carryOnly: true };
    dRow.planned = Math.round((dRow.planned + origP) * 100) / 100;
    dRow.executed = Math.round((dRow.executed + item.executedM) * 100) / 100;
    if (!item.isCarryover) dRow.carryOnly = false;
    entry.days.set(item.report.workDate, dRow);
    taskGroupMap.set(recKey, entry);
  });

  // Helper para calcular avanço consolidado por tarefa (se a tarefa bateu 100% no período, compensa dias parciais)
  const consolidatedMetricsForItems = items => {
    const localGroups = new Map();
    items.forEach(item => {
      const recKey = checkinActivityRecurrenceKey(item.report.dh, item.activity) || `${item.report.dh}|${item.activity.id}`;
      const g = localGroups.get(recKey) || { plannedTasks: 0, rawExecutedTasks: 0, plannedM: 0, executedM: 0, items: [] };
      g.plannedTasks += item.plannedTask;
      g.rawExecutedTasks += item.executedTask;
      g.plannedM = Math.round((g.plannedM + (item.isExtra ? 0 : item.origPlannedM)) * 100) / 100;
      g.executedM = Math.round((g.executedM + item.executedM) * 100) / 100;
      g.items.push(item);
      localGroups.set(recKey, g);
    });
    let executedTasks = 0;
    let completed = 0;
    let partial = 0;
    let inProgress = 0;
    let notStarted = 0;
    localGroups.forEach(g => {
      const groupCompletedByMeters = g.plannedM > 0 && g.executedM >= g.plannedM;
      if (g.plannedTasks > 0 && g.plannedM > 0) {
        executedTasks += Math.min(1, g.executedM / g.plannedM) * g.plannedTasks;
      } else {
        executedTasks += g.rawExecutedTasks;
      }
      // Conta apenas tarefas reais (planejadas/extras), sem duplicar linhas de saldo (carryover) na contagem de dias
      const countableItems = g.items.filter(it => !it.isCarryover);
      const effectiveItems = countableItems.length ? countableItems : g.items;
      if (groupCompletedByMeters) {
        completed += effectiveItems.length;
      } else if (g.executedM > 0) {
        effectiveItems.forEach(it => {
          const b = checkinActivityBucket(it.activity);
          if (b === 'completed') completed += 1;
          else partial += 1;
        });
      } else {
        effectiveItems.forEach(it => {
          const b = checkinActivityBucket(it.activity);
          if (b === 'completed') completed += 1;
          else if (b === 'partial') partial += 1;
          else if (b === 'inProgress') inProgress += 1;
          else notStarted += 1;
        });
      }
    });
    return {
      executedTasks: Math.round(executedTasks * 100) / 100,
      completed,
      partial,
      inProgress,
      notStarted
    };
  };

  const overallConsolidated = consolidatedMetricsForItems(matchedActivities);
  const totalPlannedTasks = matchedActivities.reduce((s, item) => s + item.plannedTask, 0);
  const totalExtraTasks = matchedActivities.filter(item => item.isExtra).length;
  const totalExecutedTasks = overallConsolidated.executedTasks;
  const totalCompletedTasks = overallConsolidated.completed;
  const totalPartialTasks = overallConsolidated.partial;
  const totalInProgressTasks = overallConsolidated.inProgress;
  const totalNotExecutedTasks = overallConsolidated.notStarted;
  const totalPlannedM = Math.round(matchedActivities.reduce((s, item) => s + (item.isExtra ? 0 : item.origPlannedM), 0) * 100) / 100;
  const totalExecutedM = Math.round(matchedActivities.reduce((s, item) => s + item.executedM, 0) * 100) / 100;
  const overallTaskPct = totalPlannedTasks > 0
    ? Math.round((totalExecutedTasks / totalPlannedTasks) * 100)
    : (totalExecutedTasks > 0 ? 100 : 0);

  // Agrupamento por disciplina
  const discOrder = checkinUniqueOptions([...CHECKIN_DISCIPLINES, ...matchedActivities.map(m => m.discipline)]);
  const byDiscipline = discOrder.map(disc => {
    const items = matchedActivities.filter(m => m.discipline === disc);
    if (!items.length) return null;
    const plannedTasks = items.reduce((s, m) => s + m.plannedTask, 0);
    const extraCount = items.filter(m => m.isExtra).length;
    const discMetrics = consolidatedMetricsForItems(items);
    const executedTasks = discMetrics.executedTasks;
    const completed = discMetrics.completed;
    const partial = discMetrics.partial;
    const inProgress = discMetrics.inProgress;
    const notStarted = discMetrics.notStarted;
    const plannedM = Math.round(items.reduce((s, m) => s + (m.isExtra ? 0 : m.origPlannedM), 0) * 100) / 100;
    const executedM = Math.round(items.reduce((s, m) => s + m.executedM, 0) * 100) / 100;
    const topProblems = new Map();
    items.forEach(m => {
      if (!m.activity.problemCode) return;
      const label = checkinProblemLabel(m.activity.problemCode, m.activity.problemOther);
      topProblems.set(label, (topProblems.get(label) || 0) + 1);
    });
    const topProblemStr = [...topProblems.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${k} (${v})`).join(', ') || '—';
    const adherencePct = plannedTasks > 0 ? Math.round((executedTasks / plannedTasks) * 100) : (executedTasks > 0 ? 100 : 0);
    return {
      discipline: disc,
      total: plannedTasks,
      extraCount,
      executedTasks,
      completed,
      partial,
      inProgress,
      notStarted,
      adherencePct,
      plannedM,
      executedM,
      diffM: Math.round((executedM - plannedM) * 100) / 100,
      topProblemStr
    };
  }).filter(Boolean);
  const byTaskConsolidated = [...taskGroupMap.values()]
    .map(entry => {
      const sortedDays = [...entry.days.values()].sort((a, b) => a.date.localeCompare(b.date));
      const remainingM = Math.max(0, Math.round((entry.plannedM - entry.executedM) * 100) / 100);
      const excessM = entry.executedM > entry.plannedM ? Math.round((entry.executedM - entry.plannedM) * 100) / 100 : 0;
      const pct = entry.plannedM > 0 ? Math.round((entry.executedM / entry.plannedM) * 100) : (entry.executedM > 0 ? 100 : 0);
      return { ...entry, sortedDays, daysCount: sortedDays.length, engineersLabel: [...entry.engineers].join(', '), remainingM, excessM, pct };
    })
    .sort((a, b) => {
      const aCag = /^CAG\s+/i.test(a.area) ? 0 : 1;
      const bCag = /^CAG\s+/i.test(b.area) ? 0 : 1;
      if (aCag !== bCag) return aCag - bCag;
      return b.remainingM - a.remainingM || a.area.localeCompare(b.area, 'pt-BR', { numeric: true }) || a.location.localeCompare(b.location, 'pt-BR');
    });

  // Agrupamento por Área e Local (CAG, Sala Elétrica, Corredor PDU, etc.)
  const locMap = new Map();
  matchedActivities.forEach(item => {
    const locKey = `${checkinSlug(item.area)}|${checkinSlug(item.location)}`;
    const entry = locMap.get(locKey) || {
      area: item.area,
      dh: item.report.dh,
      location: item.location,
      disciplines: new Set(),
      plannedTasks: 0,
      completed: 0,
      partial: 0,
      plannedM: 0,
      executedM: 0,
      unit: item.activity.unit || 'm'
    };
    entry.disciplines.add(item.discipline);
    entry.plannedTasks += item.plannedTask;
    if (checkinActivityBucket(item.activity) === 'completed') entry.completed += 1;
    else if (checkinActivityBucket(item.activity) === 'partial') entry.partial += 1;
    entry.plannedM = Math.round((entry.plannedM + (item.isExtra ? 0 : item.origPlannedM)) * 100) / 100;
    entry.executedM = Math.round((entry.executedM + item.executedM) * 100) / 100;
    locMap.set(locKey, entry);
  });
  const byAreaLocation = [...locMap.values()]
    .map(entry => {
      const remainingM = Math.max(0, Math.round((entry.plannedM - entry.executedM) * 100) / 100);
      const excessM = entry.executedM > entry.plannedM ? Math.round((entry.executedM - entry.plannedM) * 100) / 100 : 0;
      const pct = entry.plannedM > 0 ? Math.round((entry.executedM / entry.plannedM) * 100) : (entry.executedM > 0 ? 100 : 0);
      return { ...entry, disciplinesLabel: [...entry.disciplines].join(', '), remainingM, excessM, pct };
    })
    .sort((a, b) => {
      const aCag = /^CAG\s+/i.test(a.area) ? 0 : 1;
      const bCag = /^CAG\s+/i.test(b.area) ? 0 : 1;
      if (aCag !== bCag) return aCag - bCag;
      return b.remainingM - a.remainingM || a.area.localeCompare(b.area, 'pt-BR', { numeric: true }) || a.location.localeCompare(b.location, 'pt-BR');
    });

  const visibleByTask = checkinCurvePendingOnly
    ? byTaskConsolidated.filter(t => t.remainingM > 0)
    : byTaskConsolidated;
  const visibleByAreaLocation = checkinCurvePendingOnly
    ? byAreaLocation.filter(loc => loc.remainingM > 0)
    : byAreaLocation;

  // Situação consolidada por tarefa na aba Curva S (para indicar quando uma tarefa não iniciada num dia ficou parcial/iniciada/concluída em outro dia)
  const curvePeriodTaskMap = new Map();
  matchedActivities.forEach(({ report, activity, origPlannedM, executedM }) => {
    const key = checkinActivityRecurrenceKey(report.dh, activity);
    if (!key) return;
    const status = checkinResolveMigratedStatus(activity, activity.checkinAt, activity.checkoutAt);
    const entry = curvePeriodTaskMap.get(key) || {
      plannedTotal: 0,
      executedTotal: 0,
      lastExecDate: '',
      lastStartedDate: '',
      dates: new Set()
    };
    entry.plannedTotal = Math.round((entry.plannedTotal + origPlannedM) * 100) / 100;
    entry.executedTotal = Math.round((entry.executedTotal + executedM) * 100) / 100;
    entry.dates.add(report.workDate);
    if ((executedM > 0 || status === 'Parcial' || status === 'Concluído') && (!entry.lastExecDate || report.workDate > entry.lastExecDate)) {
      entry.lastExecDate = report.workDate;
    }
    if ((activity.checkinAt || status === 'Iniciado') && (!entry.lastStartedDate || report.workDate > entry.lastStartedDate)) {
      entry.lastStartedDate = report.workDate;
    }
    curvePeriodTaskMap.set(key, entry);
  });

  // Quadro englobado de justificativas das atividades não executadas na aba Curva S
  // Só entra aqui o que teve ZERO execução no período inteiro (se já teve avanço em algum dia, é Parcial/Concluída)
  const curveNotExecutedMap = new Map();
  matchedActivities.forEach(item => {
    const bucket = checkinActivityBucket(item.activity);
    if (bucket !== 'notStarted') return;
    const recKey = checkinActivityRecurrenceKey(item.report.dh, item.activity);
    const pInfo = recKey ? curvePeriodTaskMap.get(recKey) : null;
    if (pInfo && (pInfo.executedTotal > 0 || pInfo.lastStartedDate)) return;
    const gKey = `${recKey || item.activity.id}|${checkinSlug(item.discipline)}`;
    const entry = curveNotExecutedMap.get(gKey) || {
      dates: new Set(),
      dh: item.report.dh,
      discipline: item.discipline,
      engineers: new Set(),
      companies: new Set(),
      location: item.activity.location || '—',
      activityText: [item.activity.pstItem, item.activity.scheduleId, item.activity.activity].filter(Boolean).join(' · ') || '—',
      unit: item.activity.unit || 'm',
      plannedM: 0,
      status: checkinResolveMigratedStatus(item.activity, item.activity.checkinAt, item.activity.checkoutAt),
      laterNote: '',
      explanations: []
    };
    entry.dates.add(item.report.workDate);
    if (item.report.engineer) entry.engineers.add(item.report.engineer);
    if (item.company) entry.companies.add(item.company);
    entry.plannedM = Math.round((entry.plannedM + item.origPlannedM) * 100) / 100;
    const prob = item.activity.problemCode ? checkinProblemLabel(item.activity.problemCode, item.activity.problemOther) : '';
    const note = String(item.activity.notes || '').trim();
    const expText = [prob ? `[${prob}]` : '', note].filter(Boolean).join(' ');
    if (expText && !entry.explanations.includes(expText)) entry.explanations.push(expText);
    if (pInfo && !entry.laterNote) {
      if (pInfo.lastExecDate) {
        const dFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${pInfo.lastExecDate}T12:00:00`));
        entry.laterNote = `Parcial em ${dFmt}`;
      } else if (pInfo.lastStartedDate) {
        const dFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${pInfo.lastStartedDate}T12:00:00`));
        entry.laterNote = `Iniciada em ${dFmt}`;
      }
    }
    curveNotExecutedMap.set(gKey, entry);
  });
  const curveNotExecutedList = [...curveNotExecutedMap.values()].map(entry => ({
    ...entry,
    datesLabel: [...entry.dates].sort().map(d => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${d}T12:00:00`))).join(', '),
    engineersLabel: [...entry.engineers].join(', ') || '—',
    companiesLabel: [...entry.companies].join(', ') || '—',
    explanationText: entry.explanations.join(' | ')
  }));

  // Lista detalhada de tarefas e desvios
  const taskRows = matchedActivities
    .filter(item => !checkinCurveDeviationOnly || item.isDeviation)
    .sort((a, b) => b.report.workDate.localeCompare(a.report.workDate) || a.discipline.localeCompare(b.discipline) || a.report.dh.localeCompare(b.report.dh));

  const totalRemainingM = Math.max(0, Math.round((totalPlannedM - totalExecutedM) * 100) / 100);
  const filterText = [checkinCurveArea || 'Todas as áreas', checkinCurveLocationSearch ? `Local: "${checkinCurveLocationSearch}"` : '', checkinCurveDh || 'Todos os DHs', checkinCurveShift ? `Turno ${checkinCurveShift}` : 'Todos os turnos', checkinCurveDiscipline || 'Todas as disciplinas', checkinCurveCompany || 'Todas as empresas', checkinCurveEngineer || 'Todos os engenheiros', checkinCurveWeekday ? CHECKIN_WEEKDAYS[Number(checkinCurveWeekday)] : 'Todos os dias'].filter(Boolean).join(' · ');

  return `<section class="checkin-metrics">
    <article><small>TAREFAS PLANEJADAS</small><strong>${totalPlannedTasks}${totalExtraTasks ? ` <span style="font-size:12px;color:#6d28d9;font-weight:700;">(+${totalExtraTasks} extra)</span>` : ''}</strong></article>
    <article><small>AVANÇO EM TAREFAS (EXEC.)</small><strong style="color:${overallTaskPct >= 100 ? '#15803d' : '#0f172a'}">${checkinNumber(totalExecutedTasks, 2)} (${overallTaskPct}%)</strong><small style="display:block;margin-top:2px;font-size:10px;color:#475569;font-weight:700;">${totalCompletedTasks} concluída(s) · ${totalPartialTasks} parcial(is)${totalInProgressTasks ? ` · ${totalInProgressTasks} iniciada(s)` : ''}</small></article>
    <article><small>NÃO EXECUTADAS</small><strong style="color:${curveNotExecutedList.length ? '#b91c1c' : '#15803d'}">${curveNotExecutedList.length} ${curveNotExecutedList.length === 1 ? 'tarefa' : 'tarefas'}</strong><small style="display:block;margin-top:2px;font-size:10px;color:#475569;font-weight:700;">${totalNotExecutedTasks} dia(s) programado(s) sem exec.</small></article>
    <article><small>VOLUME (PREV. / EXEC.)</small><strong>${checkinNumber(totalPlannedM)} / ${checkinNumber(totalExecutedM)}</strong><small style="display:block;margin-top:2px;font-size:10px;color:${totalRemainingM > 0 ? '#b45309' : '#15803d'};font-weight:800;">Falta: ${checkinNumber(totalRemainingM)} m</small></article>
  </section>

  <article class="checkin-report-card">
    <header class="checkin-report-head">
      <div><p class="eyebrow">ANÁLISE POR DISCIPLINA</p><h2>Desempenho por Disciplina</h2><p>Comparativo de tarefas planejadas e avanço executado no período · ${esc(filterText)}</p></div>
    </header>
    ${byDiscipline.length ? `<div class="checkin-activity-table-wrap"><table class="checkin-activity-table checkin-plan-table">
      <thead><tr>
        <th>Disciplina</th>
        <th>Tarefas Planejadas</th>
        <th>Concluídas (100%+)</th>
        <th>Parciais</th>
        <th>Não Executadas</th>
        <th>Avanço Físico (Tarefas)</th>
        <th>Qtd Prev. / Exec.</th>
        <th>Saldo Qtd</th>
        <th>Observações / Motivos</th>
      </tr></thead>
      <tbody>
        ${byDiscipline.map(d => `<tr>
          <td><strong>${esc(d.discipline)}</strong></td>
          <td><strong>${d.total}</strong>${d.extraCount ? `<small style="color:#6d28d9;font-weight:700;">+${d.extraCount} extra(s)</small>` : ''}</td>
          <td style="color:#15803d;font-weight:700">${d.completed}</td>
          <td style="color:#b45309;font-weight:700">${d.partial}${d.inProgress ? `<small style="display:block;color:#1d4ed8;font-weight:700;">+${d.inProgress} inic.</small>` : ''}</td>
          <td style="color:${d.notStarted ? '#b91c1c' : '#64748b'};font-weight:700">${d.notStarted}</td>
          <td style="color:${d.adherencePct >= 100 ? '#15803d' : '#0f172a'};font-weight:800"><strong>${checkinNumber(d.executedTasks, 2)} (${d.adherencePct}%)</strong></td>
          <td>${checkinNumber(d.plannedM)} / ${checkinNumber(d.executedM)}</td>
          <td style="color:${d.diffM < 0 ? '#b91c1c' : '#15803d'};font-weight:700">${d.diffM > 0 ? '+' : ''}${checkinNumber(d.diffM)}</td>
          <td><small>${esc(d.topProblemStr)}</small></td>
        </tr>`).join('')}
      </tbody>
    </table></div>` : `<div class="checkin-empty"><p>Nenhuma tarefa encontrada para este filtro.</p></div>`}
  </article>

  <article class="checkin-report-card">
    <header class="checkin-report-head">
      <div>
        <p class="eyebrow" style="color:#b91c1c;">NÃO EXECUTADAS NO PERÍODO</p>
        <h2>Justificativa das Atividades Não Executadas (${curveNotExecutedList.length})</h2>
        <p>Resumo consolidado de todas as tarefas sem execução no período e o motivo registrado no diário.</p>
      </div>
    </header>
    ${curveNotExecutedList.length ? `<div class="checkin-activity-table-wrap"><table class="checkin-activity-table checkin-plan-table">
      <thead><tr>
        <th>Data(s) / DH</th>
        <th>Disciplina</th>
        <th>Engenheiro / Empresa</th>
        <th>Local / Atividade</th>
        <th>Previsto</th>
        <th>Status</th>
        <th>Explicação / Motivo</th>
      </tr></thead>
      <tbody>
        ${curveNotExecutedList.map(item => `<tr style="background:#fff8f8;">
          <td><strong>${esc(item.datesLabel)}</strong><small>${esc(item.dh)}</small></td>
          <td><span class="checkin-discipline-tag">${esc(item.discipline)}</span></td>
          <td><strong>${esc(item.engineersLabel)}</strong><small>${esc(item.companiesLabel)}</small></td>
          <td><strong>${esc(item.location)}</strong><small>${esc(item.activityText)}</small></td>
          <td><strong>${checkinNumber(item.plannedM)} ${esc(item.unit)}</strong></td>
          <td><span class="checkin-status-pill pending">${esc(item.status)}</span>${item.laterNote ? `<small style="display:block;margin-top:3px;color:#b45309;font-weight:700;">↗ ${esc(item.laterNote)}</small>` : ''}</td>
          <td style="color:${item.explanationText ? '#991b1b' : '#64748b'};font-weight:${item.explanationText ? '700' : '400'};font-style:${item.explanationText ? 'normal' : 'italic'};"><small>${esc(item.explanationText || 'Sem justificativa informada no diário.')}</small></td>
        </tr>`).join('')}
      </tbody>
    </table></div>` : `<div style="padding:12px 14px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;color:#047857;font-size:12px;font-weight:700;">✓ Todas as atividades programadas deste recorte foram executadas.</div>`}
  </article>

  <article class="checkin-report-card">
    <header class="checkin-report-head">
      <div>
        <p class="eyebrow">${checkinCurveBreakdownMode === 'task' ? 'CONSOLIDADO POR TAREFA NO PERÍODO' : 'ANÁLISE POR ÁREA E LOCAL'}</p>
        <h2>${checkinCurveBreakdownMode === 'task'
      ? `Total Programado, Executado e Falta por Tarefa (${byTaskConsolidated.length})`
      : `Programado, Executado e Saldo (Falta) por Área / Local (${byAreaLocation.length})`}</h2>
        <p>${checkinCurveBreakdownMode === 'task'
      ? 'Cada tarefa importada da planilha ou criada no sistema, consolidando os dias do período (CAG, Sala Elétrica, Corredores, etc.).'
      : 'Veja exatamente o que falta em cada CAG, Sala Elétrica, Corredor ou Data Hall. Clique em uma área ou local para filtrar a Curva S.'}</p>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <label style="display:flex;align-items:center;gap:5px;font-size:11.5px;font-weight:700;cursor:pointer;color:#b91c1c;">
          <input type="checkbox" ${checkinCurvePendingOnly ? 'checked' : ''} onchange="checkinSetCurveFilter('pendingOnly', this.checked)">
          Apenas com saldo faltando (&gt; 0)
        </label>
        <button type="button" class="button compact ${checkinCurveBreakdownMode === 'task' ? 'button-dark' : 'button-outline'}" onclick="checkinSetCurveFilter('breakdownMode', 'task')">Por Tarefa (${visibleByTask.length})</button>
        <button type="button" class="button compact ${checkinCurveBreakdownMode === 'area' ? 'button-dark' : 'button-outline'}" onclick="checkinSetCurveFilter('breakdownMode', 'area')">Por Área / Local (${visibleByAreaLocation.length})</button>
        ${(checkinCurveArea || checkinCurveLocationSearch) ? `<button type="button" class="button button-outline compact" onclick="checkinClearCurveAreaLocation()">Limpar filtro</button>` : ''}
      </div>
    </header>
    ${checkinCurveBreakdownMode === 'task'
      ? (visibleByTask.length ? `<div class="checkin-activity-table-wrap"><table class="checkin-activity-table checkin-plan-table">
        <thead><tr>
          <th>Área / Local</th>
          <th>Tarefa (Planilha / Sistema)</th>
          <th>Disciplina / Eng.</th>
          <th>Programação por dia</th>
          <th>Total Previsto</th>
          <th>Total Executado</th>
          <th>Falta (Saldo)</th>
          <th>% Avanço</th>
          <th>Ação</th>
        </tr></thead>
        <tbody>
          ${visibleByTask.map(t => {
        const isOver = t.excessM > 0 && t.plannedM > 0;
        const barClass = isOver ? 'is-warn' : t.pct >= 100 ? '' : t.pct >= 50 ? 'is-warn' : 'is-low';
        const isAreaActive = checkinCurveArea === t.area;
        const subSum = checkinSubItemsSummary(t.subItems);
        const dayChips = t.sortedDays.map(d => {
          const shortDate = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${d.date}T12:00:00`));
          const isCarryChip = d.carryOnly && d.planned === 0 && d.executed === 0;
          const chipClass = isCarryChip ? '' : d.planned > 0 && d.executed > d.planned ? 'is-over' : d.planned > 0 && d.executed >= d.planned ? 'is-done' : d.executed > 0 ? 'is-partial' : '';
          const label = isCarryChip ? `${shortDate}: saldo` : `${shortDate}: ${checkinNumber(d.executed)}/${checkinNumber(d.planned)} ${esc(t.unit)}`;
          return `<button type="button" class="checkin-day-chip ${chipClass}" onclick="checkinJumpToDay('${esc(d.date)}','${esc(t.dh)}','${esc(t.area)}')" title="Clique para abrir ${checkinFormatDate(d.date)} no Diário e conferir/corrigir">${label}</button>`;
        }).join('');
        return `<tr>
              <td>
                <button type="button" class="checkin-area-row-btn ${isAreaActive ? 'is-active' : ''}" onclick="checkinSetCurveFilter('area', '${esc(isAreaActive ? '' : t.area)}')">${esc(t.area)}${t.area !== t.dh ? ` <small style="color:#64748b;font-weight:600;">(${esc(t.dh)})</small>` : ''}</button>
                <small style="display:block;margin-top:3px;font-weight:700;color:#334155;">${esc(t.location)}</small>
              </td>
              <td>
                ${t.isExtra ? `<span class="checkin-extra-pill">➕ Extra</span>` : ''}
                <strong>${esc(t.activityText || '—')}</strong>
                <small>${esc([t.pstItem ? `Item ${t.pstItem}` : '', t.scheduleId].filter(Boolean).join(' · ') || 'Criada no sistema')}</small>
                ${subSum ? `<small style="display:block;margin-top:3px;color:#0369a1;font-weight:700;">🔧 ${subSum.done}/${subSum.total}${subSum.pendingLabels.length ? ` · Falta: ${esc(subSum.pendingLabels.join(', '))}` : ' · Concluídas'}</small>` : ''}
              </td>
              <td><span class="checkin-discipline-tag">${esc(t.discipline)}</span><small>${esc(t.engineersLabel || '—')}</small></td>
              <td style="min-width:190px;">
                <small style="font-weight:700;color:#334155;">${t.daysCount} dia(s)</small>
                <div class="checkin-day-chips">${dayChips}</div>
              </td>
              <td><strong>${checkinNumber(t.plannedM)} ${esc(t.unit)}</strong></td>
              <td style="color:${isOver ? '#b45309' : '#15803d'};font-weight:800;">${checkinNumber(t.executedM)} ${esc(t.unit)}</td>
              <td style="color:${isOver ? '#b91c1c' : t.remainingM > 0 ? '#b91c1c' : '#15803d'};font-weight:800;">${isOver ? `⚠️ Excedeu +${checkinNumber(t.excessM)} ${esc(t.unit)}` : t.remainingM > 0 ? `${checkinNumber(t.remainingM)} ${esc(t.unit)}` : `0 ${esc(t.unit)}`}</td>
              <td style="min-width:115px;">
                <strong style="color:${isOver ? '#b91c1c' : 'inherit'}">${t.pct}%</strong>
                <div class="checkin-mini-bar" style="margin-top:4px;"><div class="checkin-mini-bar-fill ${barClass}" style="width:${Math.min(100, Math.max(0, t.pct))}%"></div></div>
              </td>
              <td><button type="button" class="button button-outline compact" onclick="checkinOpenTaskEditor('${esc(t.key)}','${esc(checkinCurveStart)}','${esc(checkinCurveEnd)}')">✏️ Editar</button></td>
            </tr>`;
      }).join('')}
        </tbody>
      </table></div>` : `<div class="checkin-empty"><p>Nenhuma tarefa encontrada para este filtro.</p></div>`)
      : (visibleByAreaLocation.length ? `<div class="checkin-activity-table-wrap"><table class="checkin-activity-table checkin-plan-table">
        <thead><tr>
          <th>Área / DH</th>
          <th>Local / Sala</th>
          <th>Disciplina(s)</th>
          <th>Tarefas (Plan. / Concl.)</th>
          <th>Previsto</th>
          <th>Executado</th>
          <th>Falta (Saldo)</th>
          <th>% Avanço</th>
        </tr></thead>
        <tbody>
          ${visibleByAreaLocation.map(loc => {
        const barClass = loc.pct >= 100 ? '' : loc.pct >= 50 ? 'is-warn' : 'is-low';
        const isAreaActive = checkinCurveArea === loc.area;
        const isLocActive = checkinNormalizeSearchText(checkinCurveLocationSearch) === checkinNormalizeSearchText(loc.location) && Boolean(checkinCurveLocationSearch);
        return `<tr>
              <td><button type="button" class="checkin-area-row-btn ${isAreaActive ? 'is-active' : ''}" onclick="checkinSetCurveFilter('area', '${esc(isAreaActive ? '' : loc.area)}')">${esc(loc.area)}${loc.area !== loc.dh ? ` <small style="color:#64748b;font-weight:600;">(${esc(loc.dh)})</small>` : ''}</button></td>
              <td><button type="button" class="checkin-area-row-btn ${isLocActive ? 'is-active' : ''}" onclick="checkinSetCurveFilter('locationSearch', '${esc(isLocActive ? '' : loc.location)}')">${esc(loc.location)}</button></td>
              <td><small>${esc(loc.disciplinesLabel)}</small></td>
              <td><strong>${loc.plannedTasks}</strong> <small>(${loc.completed} concl.${loc.partial ? ` · ${loc.partial} parc.` : ''})</small></td>
              <td><strong>${checkinNumber(loc.plannedM)} ${esc(loc.unit)}</strong></td>
              <td style="color:#15803d;font-weight:800;">${checkinNumber(loc.executedM)} ${esc(loc.unit)}</td>
              <td style="color:${loc.remainingM > 0 ? '#b91c1c' : '#15803d'};font-weight:800;">${loc.remainingM > 0 ? `${checkinNumber(loc.remainingM)} ${esc(loc.unit)}` : loc.excessM > 0 ? `0 (+${checkinNumber(loc.excessM)} ${esc(loc.unit)})` : `0 ${esc(loc.unit)}`}</td>
              <td style="min-width:120px;">
                <strong>${loc.pct}%</strong>
                <div class="checkin-mini-bar" style="margin-top:4px;"><div class="checkin-mini-bar-fill ${barClass}" style="width:${Math.min(100, Math.max(0, loc.pct))}%"></div></div>
              </td>
            </tr>`;
      }).join('')}
        </tbody>
      </table></div>` : `<div class="checkin-empty"><p>Nenhum local encontrado para este filtro.</p></div>`)}
  </article>

  <article class="checkin-curve-card"><header><div><p class="eyebrow">ACOMPANHAMENTO FÍSICO</p><h2>Curva S — ${isTasksMetric ? 'Tarefas Planejadas x Avanço Executado (Proporcional)' : 'Quantidade Planejada x Executada'}</h2><p>Acumulado diário (${isTasksMetric ? 'peso 1,0 por tarefa planejada · avanço proporcional ao volume executado' : 'em quantidade/metros'}) · ${checkinFormatDate(checkinCurveStart)} a ${checkinFormatDate(checkinCurveEnd)}</p></div><div class="checkin-curve-legend"><span class="planned">${isTasksMetric ? `Tarefas planejadas (${checkinNumber(points.at(-1)?.planned || 0, 2)})` : `Planejado (${checkinNumber(points.at(-1)?.planned || 0, 1)})`}</span><span class="executed">${isTasksMetric ? `Avanço executado (${checkinNumber(points.at(-1)?.executed || 0, 2)})` : `Executado (${checkinNumber(points.at(-1)?.executed || 0, 1)})`}</span></div></header>
    ${points.length ? `<div class="checkin-chart-scroll"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Curva S acumulada">
      ${ticks.map(value => `<g><line x1="${left}" y1="${y(value)}" x2="${width - right}" y2="${y(value)}"/><text x="${left - 8}" y="${y(value) + 4}" text-anchor="end">${checkinNumber(value, tickDigits)}</text></g>`).join('')}
      <path class="curve-planned" d="${pathFor('planned')}"/><path class="curve-executed" d="${pathFor('executed')}"/>
      ${points.map((point, index) => `<g><circle class="point-planned" cx="${x(index)}" cy="${y(point.planned)}" r="3"><title>${checkinFormatDate(point.date)} — Planejado: ${checkinNumber(point.planned, 2)}</title></circle><circle class="point-executed" cx="${x(index)}" cy="${y(point.executed)}" r="3"><title>${checkinFormatDate(point.date)} — Executado: ${checkinNumber(point.executed, 2)}</title></circle>${dateLabelIndices.has(index) ? `<text class="curve-date" x="${x(index)}" y="${height - 16}" text-anchor="middle">${new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${point.date}T12:00:00`))}</text>` : ''}</g>`).join('')}
    </svg></div>` : `<div class="checkin-empty"><h2>Selecione um intervalo válido</h2></div>`}
    ${matchedActivities.length ? '' : `<p class="checkin-curve-empty">Ainda não há planejamento ou executado no recorte escolhido.</p>`}
  </article>

  <article class="checkin-report-card">
    <header class="checkin-report-head">
      <div><p class="eyebrow">DETALHAMENTO POR TAREFA E DISCIPLINA</p><h2>Análise de Desvios por Tarefa (${taskRows.length})</h2><p>Visualize cada atividade, a diferença entre previsto e executado, status e causa do desvio.</p></div>
      <label style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;cursor:pointer;">
        <input type="checkbox" ${checkinCurveDeviationOnly ? 'checked' : ''} onchange="checkinSetCurveFilter('deviationOnly', this.checked)">
        Mostrar apenas tarefas com desvio
      </label>
    </header>
    ${taskRows.length ? `<div class="checkin-activity-table-wrap"><table class="checkin-activity-table checkin-plan-table">
      <thead><tr>
        <th>Data / DH</th>
        <th>Disciplina / Turno</th>
        <th>Engenheiro / Empresa</th>
        <th>Item / Local / Tarefa</th>
        <th>Previsto</th>
        <th>Executado</th>
        <th>Desvio (Saldo)</th>
        <th>% (Peso Tarefa)</th>
        <th>Status</th>
        <th>Cód. Problema / Imprevisto</th>
        <th>Observações</th>
      </tr></thead>
      <tbody>
        ${taskRows.map(({ report, activity, discipline, shift, company, isExtra, isCarryover, executedTask, plannedM, executedM, diffM }) => {
        const pct = plannedM > 0 ? `${checkinNumber(executedM / plannedM * 100, 0)}%` : executedM > 0 ? '100%' : '0%';
        const probLabel = activity.problemCode ? checkinProblemLabel(activity.problemCode, activity.problemOther) : '—';
        const currentStatus = checkinResolveMigratedStatus(activity, activity.checkinAt, activity.checkoutAt);
        const bucket = checkinActivityBucket(activity);
        const recKey = checkinActivityRecurrenceKey(report.dh, activity);
        const pInfo = recKey ? curvePeriodTaskMap.get(recKey) : null;
        let laterBadgeHtml = '';
        if (pInfo && pInfo.dates.size > 1 && bucket !== 'completed') {
          if (pInfo.plannedTotal > 0 && pInfo.executedTotal >= pInfo.plannedTotal && pInfo.lastExecDate && pInfo.lastExecDate > report.workDate) {
            const dFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${pInfo.lastExecDate}T12:00:00`));
            laterBadgeHtml = `<small style="display:block;margin-top:3px;color:#047857;font-weight:800;">✓ Concluída em ${dFmt}</small>`;
          } else if (pInfo.lastExecDate && pInfo.lastExecDate > report.workDate) {
            const dFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${pInfo.lastExecDate}T12:00:00`));
            laterBadgeHtml = `<small style="display:block;margin-top:3px;color:#b45309;font-weight:800;">↗ Parcial em ${dFmt}</small>`;
          } else if (pInfo.lastStartedDate && pInfo.lastStartedDate > report.workDate) {
            const dFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${pInfo.lastStartedDate}T12:00:00`));
            laterBadgeHtml = `<small style="display:block;margin-top:3px;color:#1d4ed8;font-weight:800;">↗ Iniciada em ${dFmt}</small>`;
          }
        }
        return `<tr style="${bucket === 'notStarted' ? 'background:#fff5f5;' : ''}">
            <td><strong>${checkinFormatDate(report.workDate)}</strong><small>${esc(report.dh)}</small></td>
            <td><span class="checkin-discipline-tag">${esc(discipline)}</span><small>${shift === 'Noturno' ? '🌙 Noturno' : '☀️ Diurno'}</small></td>
            <td><strong>${esc(report.engineer)}</strong><small>${esc(company || '—')}</small></td>
            <td>${isExtra ? `<span class="checkin-extra-pill">➕ Extra (não programada)</span>` : ''}${isCarryover ? `<span class="checkin-carryover-pill">↩️ Saldo de ${esc(checkinFormatDate(activity.carryoverFromDate))}</span>` : ''}<strong>${esc(activity.location || '—')}</strong><small>${esc([activity.pstItem, activity.scheduleId, activity.activity].filter(Boolean).join(' · '))}</small></td>
            <td>${checkinNumber(plannedM)} ${esc(activity.unit || 'm')}${isExtra ? '<small style="color:#6d28d9;font-weight:700;">Estimado (Extra)</small>' : isCarryover ? '<small style="color:#b45309;font-weight:700;">Saldo reprogramado</small>' : ''}</td>
            <td><strong>${checkinNumber(executedM)} ${esc(activity.unit || 'm')}</strong></td>
            <td style="color:${diffM < 0 ? '#b91c1c' : '#15803d'};font-weight:800">${diffM > 0 ? '+' : ''}${checkinNumber(diffM)} ${esc(activity.unit || 'm')}</td>
            <td><strong>${pct}</strong><small>${checkinNumber(executedTask, 2)} tarefa</small></td>
            <td><span class="checkin-status-pill ${currentStatus === 'Concluído' ? 'closed' : currentStatus === 'Iniciado' || currentStatus === 'Parcial' ? 'running' : 'pending'}">${esc(currentStatus)}</span>${laterBadgeHtml}</td>
            <td style="color:${activity.problemCode && bucket !== 'completed' ? '#b91c1c' : 'inherit'};font-weight:${activity.problemCode && bucket !== 'completed' ? '700' : '400'}">${esc(probLabel)}</td>
            <td><small>${esc(activity.notes || '—')}</small></td>
          </tr>`;
      }).join('')}
      </tbody>
    </table></div>` : `<div class="checkin-empty"><p>Nenhuma tarefa com desvio no recorte selecionado.</p></div>`}
  </article>`;
}

function checkinRenderCurve(engineers, dataHalls, disciplines, companies) {
  const isTasksMetric = checkinCurveMetric === 'tasks';
  const areas = checkinAllAreas();
  return `<section class="checkin-filter-panel checkin-curve-filters">
    <label><span>Data inicial</span><input type="date" data-checkin-curve-start value="${checkinCurveStart}" oninput="checkinSetCurveRange('start',this.value)" onchange="checkinSetCurveRange('start',this.value)"></label>
    <label><span>Data final</span><input type="date" data-checkin-curve-end value="${checkinCurveEnd}" oninput="checkinSetCurveRange('end',this.value)" onchange="checkinSetCurveRange('end',this.value)"></label>
    <label><span>Turno</span><select onchange="checkinSetCurveFilter('shift',this.value)">${checkinShiftSelectOptions(checkinCurveShift, 'Todos')}</select></label>
    <label><span>Disciplina</span><select onchange="checkinSetCurveFilter('discipline',this.value)">${checkinSelectOptions(disciplines, checkinCurveDiscipline, 'Todas')}</select></label>
    <label><span>Empresa</span><select onchange="checkinSetCurveFilter('company',this.value)">${checkinSelectOptions(companies, checkinCurveCompany, 'Todas')}</select></label>
    <label><span>Engenheiro</span><select onchange="checkinSetCurveFilter('engineer',this.value)">${checkinSelectOptions(engineers, checkinCurveEngineer, 'Todos')}</select></label>
    <label><span>Data Hall</span><select onchange="checkinSetCurveFilter('dh',this.value)">${checkinSelectOptions(dataHalls, checkinCurveDh, 'Todos')}</select></label>
    <label><span>Área / CAG</span><select data-checkin-curve-area onchange="checkinSetCurveFilter('area',this.value)">${checkinSelectOptions(areas, checkinCurveArea, 'Todas')}</select></label>
    <label><span>Buscar local / tarefa</span><input type="search" data-checkin-curve-loc-search value="${esc(checkinCurveLocationSearch)}" placeholder="Ex.: CAG 4, Sala Elétrica, tubulação..." oninput="checkinSetCurveFilter('locationSearch',this.value)"></label>
    <label><span>Dia da semana</span><select onchange="checkinSetCurveFilter('weekday',this.value)"><option value="">Todos</option>${CHECKIN_WEEKDAYS.map((day, index) => `<option value="${index}" ${checkinCurveWeekday === String(index) ? 'selected' : ''}>${day}</option>`).join('')}</select></label>
    <label><span>Unidade do gráfico</span><select onchange="checkinSetCurveFilter('metric',this.value)">
      <option value="tasks" ${isTasksMetric ? 'selected' : ''}>Por tarefas (Avanço proporcional x Planejadas)</option>
      <option value="meters" ${!isTasksMetric ? 'selected' : ''}>Por quantidade / metros</option>
    </select></label>
    <button class="button button-dark" onclick="checkinOpenReportPDF('curve')">${icon('print')} Extrair Relatório PDF</button>
  </section>
  <div id="checkinCurveResults">
    ${checkinRenderCurveResults()}
  </div>`;
}

function checkinClearCurveAreaLocation() {
  checkinCurveArea = '';
  checkinCurveLocationSearch = '';
  const areaSelect = document.querySelector('[data-checkin-curve-area]');
  if (areaSelect) areaSelect.value = '';
  const locInput = document.querySelector('[data-checkin-curve-loc-search]');
  if (locInput) locInput.value = '';
  const resultsEl = document.getElementById('checkinCurveResults');
  if (resultsEl && checkinActiveTab === 'curva') {
    resultsEl.innerHTML = checkinRenderCurveResults();
    if (typeof hydrateIcons === 'function') hydrateIcons();
    return;
  }
  renderCheckIn();
}

function checkinSetCurveRange(which, value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(String(value).trim())) return;
  if (which === 'start') checkinCurveStart = String(value).trim();
  else checkinCurveEnd = String(value).trim();
  const resultsEl = document.getElementById('checkinCurveResults');
  if (resultsEl && checkinActiveTab === 'curva') {
    resultsEl.innerHTML = checkinRenderCurveResults();
    if (typeof hydrateIcons === 'function') hydrateIcons();
    return;
  }
  renderCheckIn();
}

function checkinSetCurveFilter(which, value) {
  checkinSyncFiltersFromDom();
  if (which === 'engineer') checkinCurveEngineer = value;
  else if (which === 'discipline') checkinCurveDiscipline = value;
  else if (which === 'shift') checkinCurveShift = value;
  else if (which === 'company') checkinCurveCompany = value;
  else if (which === 'area') checkinCurveArea = value;
  else if (which === 'locationSearch') checkinCurveLocationSearch = value;
  else if (which === 'weekday') checkinCurveWeekday = value;
  else if (which === 'metric') checkinCurveMetric = value;
  else if (which === 'breakdownMode') checkinCurveBreakdownMode = value === 'area' ? 'area' : 'task';
  else if (which === 'pendingOnly') checkinCurvePendingOnly = Boolean(value);
  else if (which === 'deviationOnly') checkinCurveDeviationOnly = Boolean(value);
  else checkinCurveDh = value;
  const resultsEl = document.getElementById('checkinCurveResults');
  if (resultsEl && checkinActiveTab === 'curva') {
    resultsEl.innerHTML = checkinRenderCurveResults();
    if (which === 'area') {
      const areaSelect = document.querySelector('[data-checkin-curve-area]');
      if (areaSelect) areaSelect.value = checkinCurveArea;
    }
    if (which === 'locationSearch') {
      const locInput = document.querySelector('[data-checkin-curve-loc-search]');
      if (locInput && locInput.value !== checkinCurveLocationSearch) locInput.value = checkinCurveLocationSearch;
    }
    if (typeof hydrateIcons === 'function') hydrateIcons();
    return;
  }
  renderCheckIn();
}

function checkinSetPdfDailyChartWindow(mode, scope = 'checkin') {
  checkinPdfDailyChartWindow = mode === '14d' ? '14d' : 'week';
  checkinOpenReportPDF(scope);
}

function checkinTogglePdfHideSettledCarryover(checked, scope = 'checkin') {
  checkinPdfHideSettledCarryover = Boolean(checked);
  checkinOpenReportPDF(scope);
}

function checkinOpenReportPDF(initialScope = '') {
  checkinSyncFiltersFromDom();
  const isCurve = initialScope === 'curve' || (!initialScope && checkinActiveTab === 'curva');
  const isDaily = !isCurve;
  const dailyMode = !isDaily
    ? 'curve'
    : (initialScope === 'checkout' ? 'checkout' : 'checkin');
  const isCheckinReport = dailyMode === 'checkin';
  const isCheckoutReport = dailyMode === 'checkout';

  const startDate = isDaily ? checkinSelectedDate : checkinCurveStart;
  const endDate = isDaily ? checkinSelectedDate : checkinCurveEnd;
  const filterDh = isDaily ? checkinDhFilter : checkinCurveDh;
  const filterArea = isDaily ? checkinAreaFilter : checkinCurveArea;
  const filterLocationNorm = isDaily ? '' : checkinNormalizeSearchText(checkinCurveLocationSearch);
  const filterDisc = isDaily ? checkinDisciplineFilter : checkinCurveDiscipline;
  const filterShift = isDaily ? checkinShiftFilter : checkinCurveShift;
  const filterCompany = isDaily ? checkinCompanyFilter : checkinCurveCompany;
  const filterEng = isDaily ? checkinEngineerFilter : checkinCurveEngineer;
  const filterWeekday = isDaily ? '' : checkinCurveWeekday;
  const isTasksMetric = checkinCurveMetric === 'tasks';

  // Captura rascunhos visíveis na tela se estiver no diário
  document.querySelectorAll('[data-report-card]').forEach(card => {
    const repId = card.dataset.reportCard;
    const captured = checkinCaptureReport(repId);
    if (captured) {
      const idx = checkinReports.findIndex(r => r.id === repId);
      if (idx >= 0) checkinReports[idx] = captured;
    }
  });

  // Dados para a tabela e indicadores do escopo selecionado
  const scopeReports = checkinReports.filter(report =>
    report.workDate >= startDate && report.workDate <= endDate
    && checkinEngineerMatchesFilter(report.engineer, filterEng)
    && (!filterDh || report.dh === filterDh)
    && (!filterWeekday || String(new Date(`${report.workDate}T12:00:00`).getDay()) === filterWeekday)
  );

  let settledCarryoverCount = 0;
  const matchedActivities = [];
  scopeReports.forEach(report => {
    (report.activities || []).forEach(activity => {
      const actDiscipline = checkinCurveActivityDiscipline(report, activity) || 'Sem disciplina';
      const actShift = checkinGetActivityShift(report, activity);
      const actCompany = checkinGetActivityCompany(report, activity, { onlyWhenStarted: true });
      if (filterDisc && actDiscipline !== filterDisc) return;
      if (filterShift && actShift !== filterShift) return;
      if (filterCompany && actCompany !== filterCompany) return;
      const actArea = checkinExtractAreaLabel(report, activity);
      const actLocation = checkinExtractLocationLabel(report, activity);
      if (filterArea && actArea !== filterArea) return;
      if (filterLocationNorm && !checkinNormalizeSearchText([actArea, report.dh, actLocation, activity.activity].filter(Boolean).join(' ')).includes(filterLocationNorm)) return;

      const plannedM = checkinParseNumber(activity.plannedMeters);
      const origPlannedM = checkinActivityOriginalPlannedMeters(activity);
      const executedM = checkinParseNumber(activity.executedMeters);
      const isCompleted = checkinIsActivityCompleted(activity);
      const isDeviation = checkinIsActivityDeviation(activity);
      const isCarryover = checkinIsCarryoverActivity(activity);
      const carryoverAddedM = checkinParseNumber(activity.carryoverAddedMeters);
      const isSettledCarryover = isCarryover && (Boolean(activity.checkoutAt) || isCompleted);
      if (isSettledCarryover) settledCarryoverCount += 1;
      if (isCheckinReport && checkinPdfHideSettledCarryover && isSettledCarryover) return;
      const { isExtra, plannedTask, executedTask, progressPct } = checkinActivityTaskProgress(activity);

      matchedActivities.push({
        report,
        activity,
        discipline: actDiscipline,
        shift: actShift,
        company: actCompany,
        isExtra,
        isCarryover,
        carryoverAddedM,
        plannedTask,
        executedTask,
        progressPct,
        plannedM,
        origPlannedM,
        executedM,
        diffM: executedM - (isExtra ? 0 : origPlannedM),
        isCompleted,
        isDeviation
      });
    });
  });

  // Dados acumulados para o gráfico da Curva S (no modo diário, padrão = semana atual até o dia selecionado; opcional 14 dias)
  const selectedWeekStart = checkinWeekBounds(checkinSelectedDate).start;
  const chartStart = isDaily
    ? (checkinPdfDailyChartWindow === '14d' ? checkinDateOffset(checkinSelectedDate, -13) : selectedWeekStart)
    : checkinCurveStart;
  const chartEnd = isDaily ? checkinSelectedDate : checkinCurveEnd;
  const chartReports = checkinReports.filter(report =>
    report.workDate >= chartStart && report.workDate <= chartEnd
    && checkinEngineerMatchesFilter(report.engineer, filterEng)
    && (!filterDh || report.dh === filterDh)
    && (!filterWeekday || String(new Date(`${report.workDate}T12:00:00`).getDay()) === filterWeekday)
  );

  const byDate = new Map();
  chartReports.forEach(report => {
    const row = byDate.get(report.workDate) || { plannedTasks: 0, completedTasks: 0, plannedMeters: 0, executedMeters: 0 };
    (report.activities || []).forEach(activity => {
      const actDiscipline = checkinCurveActivityDiscipline(report, activity) || 'Sem disciplina';
      const actShift = checkinGetActivityShift(report, activity);
      const actCompany = checkinGetActivityCompany(report, activity, { onlyWhenStarted: true });
      if (filterDisc && actDiscipline !== filterDisc) return;
      if (filterShift && actShift !== filterShift) return;
      if (filterCompany && actCompany !== filterCompany) return;
      const actArea = checkinExtractAreaLabel(report, activity);
      const actLocation = checkinExtractLocationLabel(report, activity);
      if (filterArea && actArea !== filterArea) return;
      if (filterLocationNorm && !checkinNormalizeSearchText([actArea, report.dh, actLocation, activity.activity].filter(Boolean).join(' ')).includes(filterLocationNorm)) return;
      const executedM = checkinParseNumber(activity.executedMeters);
      if (activity.carryoverDismissed && executedM === 0 && !activity.checkinAt && !activity.checkoutAt) return;
      const { isExtra, plannedTask, executedTask } = checkinActivityTaskProgress(activity);
      row.plannedTasks += plannedTask;
      row.completedTasks += executedTask;
      row.plannedMeters += isExtra ? 0 : checkinActivityOriginalPlannedMeters(activity);
      row.executedMeters += executedM;
    });
    byDate.set(report.workDate, row);
  });

  const dates = [];
  if (chartStart && chartEnd && chartEnd >= chartStart) {
    for (let d = chartStart; d <= chartEnd; d = checkinDateOffset(d, 1)) dates.push(d);
  }
  let cumPlanned = 0;
  let cumExecuted = 0;
  const points = dates.map(date => {
    const daily = byDate.get(date) || { plannedTasks: 0, completedTasks: 0, plannedMeters: 0, executedMeters: 0 };
    cumPlanned += isTasksMetric ? daily.plannedTasks : daily.plannedMeters;
    cumExecuted += isTasksMetric ? daily.completedTasks : daily.executedMeters;
    return { date, planned: cumPlanned, executed: cumExecuted };
  });

  const maxValue = Math.max(1, ...points.map(p => Math.max(p.planned, p.executed)));
  const tickDigits = isTasksMetric && maxValue < 10 ? 1 : 0;
  const width = 880, height = 230, left = 48, right = 20, top = 18, bottom = 38;
  const chartWidth = width - left - right, chartHeight = height - top - bottom;
  const x = index => left + (points.length <= 1 ? chartWidth / 2 : index * chartWidth / (points.length - 1));
  const y = value => top + chartHeight - value / maxValue * chartHeight;
  const dateLabelCount = Math.min(10, points.length);
  const dateLabelIndices = new Set(Array.from({ length: dateLabelCount }, (_, index) =>
    dateLabelCount <= 1 ? 0 : Math.round(index * (points.length - 1) / (dateLabelCount - 1))
  ));
  const pathFor = key => points.map((p, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  const ticks = [0, maxValue / 2, maxValue];

  // KPIs (sem "Tarefas c/ Desvio" no cabeçalho — apenas Executadas e Não Executadas)
  // No Fechamento do Dia (isDaily), considera todas as tarefas e metragens previstas no dia (inclusive saldos trazidos);
  // no Período (Curva S), consolida por tarefa para que metas batidas ao longo da semana contem como 100% concluídas.
  const kpiPlannedTask = item => (isDaily ? (item.isExtra ? 0 : 1) : item.plannedTask);
  const kpiPlannedM = item => (item.isExtra ? 0 : (isDaily ? item.plannedM : item.origPlannedM));

  const pdfMetricsForItems = items => {
    if (isDaily) {
      return {
        executedTasks: Math.round(items.reduce((s, m) => s + m.executedTask, 0) * 100) / 100,
        completed: items.filter(m => checkinActivityBucket(m.activity) === 'completed').length,
        partial: items.filter(m => checkinActivityBucket(m.activity) === 'partial').length,
        inProgress: items.filter(m => checkinActivityBucket(m.activity) === 'inProgress').length,
        notStarted: items.filter(m => checkinActivityBucket(m.activity) === 'notStarted').length
      };
    }
    const localGroups = new Map();
    items.forEach(item => {
      const recKey = checkinActivityRecurrenceKey(item.report.dh, item.activity) || `${item.report.dh}|${item.activity.id}`;
      const g = localGroups.get(recKey) || { plannedTasks: 0, rawExecutedTasks: 0, plannedM: 0, executedM: 0, items: [] };
      g.plannedTasks += item.plannedTask;
      g.rawExecutedTasks += item.executedTask;
      g.plannedM = Math.round((g.plannedM + (item.isExtra ? 0 : item.origPlannedM)) * 100) / 100;
      g.executedM = Math.round((g.executedM + item.executedM) * 100) / 100;
      g.items.push(item);
      localGroups.set(recKey, g);
    });
    let executedTasks = 0, completed = 0, partial = 0, inProgress = 0, notStarted = 0;
    localGroups.forEach(g => {
      const groupDone = g.plannedM > 0 && g.executedM >= g.plannedM;
      if (g.plannedTasks > 0 && g.plannedM > 0) {
        executedTasks += Math.min(1, g.executedM / g.plannedM) * g.plannedTasks;
      } else {
        executedTasks += g.rawExecutedTasks;
      }
      const countableItems = g.items.filter(it => !it.isCarryover);
      const effectiveItems = countableItems.length ? countableItems : g.items;
      if (groupDone) {
        completed += effectiveItems.length;
      } else if (g.executedM > 0) {
        effectiveItems.forEach(it => {
          const b = checkinActivityBucket(it.activity);
          if (b === 'completed') completed += 1;
          else partial += 1;
        });
      } else {
        effectiveItems.forEach(it => {
          const b = checkinActivityBucket(it.activity);
          if (b === 'completed') completed += 1;
          else if (b === 'partial') partial += 1;
          else if (b === 'inProgress') inProgress += 1;
          else notStarted += 1;
        });
      }
    });
    return { executedTasks: Math.round(executedTasks * 100) / 100, completed, partial, inProgress, notStarted };
  };

  const overallPdfMetrics = pdfMetricsForItems(matchedActivities);
  const totalPlannedTasks = matchedActivities.reduce((s, item) => s + kpiPlannedTask(item), 0);
  const totalExtraTasks = matchedActivities.filter(item => item.isExtra).length;
  const totalExecutedTasks = overallPdfMetrics.executedTasks;
  const totalCompletedTasks = overallPdfMetrics.completed;
  const totalPartialTasks = overallPdfMetrics.partial;
  const totalInProgressTasks = overallPdfMetrics.inProgress;
  const totalExecutedCount = totalCompletedTasks + totalPartialTasks;
  const totalNotExecutedTasks = overallPdfMetrics.notStarted;
  const totalPlannedM = Math.round(matchedActivities.reduce((s, item) => s + kpiPlannedM(item), 0) * 100) / 100;
  const totalExecutedM = Math.round(matchedActivities.reduce((s, item) => s + item.executedM, 0) * 100) / 100;
  const totalCrew = matchedActivities.reduce((s, item) => s + (Number(item.activity.actualCrew) || 0), 0);
  const totalPta = matchedActivities.reduce((s, item) => s + (Number(item.activity.ptaCount) || 0), 0);
  const totalForklift = matchedActivities.reduce((s, item) => s + (Number(item.activity.forkliftCount) || 0), 0);

  // Pico e média diária de efetivo e equipamentos (evita somar 14 PTAs/empilhadeiras ao longo da semana)
  const dailyResourcesMap = new Map();
  matchedActivities.forEach(({ report, activity }) => {
    const dKey = report.workDate;
    const entry = dailyResourcesMap.get(dKey) || { crew: 0, pta: 0, forklift: 0 };
    entry.crew += Number(activity.actualCrew) || 0;
    entry.pta += Number(activity.ptaCount) || 0;
    entry.forklift += Number(activity.forkliftCount) || 0;
    dailyResourcesMap.set(dKey, entry);
  });
  const dailyResourceList = [...dailyResourcesMap.values()];
  const crewDays = dailyResourceList.filter(d => d.crew > 0);
  const peakCrew = crewDays.length ? Math.max(...crewDays.map(d => d.crew)) : 0;
  const avgCrew = crewDays.length ? Math.round((crewDays.reduce((s, d) => s + d.crew, 0) / crewDays.length) * 10) / 10 : 0;
  const ptaDays = dailyResourceList.filter(d => d.pta > 0);
  const peakPta = ptaDays.length ? Math.max(...ptaDays.map(d => d.pta)) : 0;
  const forkDays = dailyResourceList.filter(d => d.forklift > 0);
  const peakForklift = forkDays.length ? Math.max(...forkDays.map(d => d.forklift)) : 0;

  const adherencePct = totalPlannedTasks > 0 ? Math.round((totalExecutedTasks / totalPlannedTasks) * 100) : (totalExecutedTasks > 0 ? 100 : 0);

  // Situação consolidada por tarefa ao longo do período (para indicar quando algo não feito num dia foi concluído/parcial/iniciado em outro dia)
  const periodTaskMap = new Map();
  matchedActivities.forEach(({ report, activity, origPlannedM, executedM }) => {
    const key = checkinActivityRecurrenceKey(report.dh, activity);
    if (!key) return;
    const status = checkinResolveMigratedStatus(activity, activity.checkinAt, activity.checkoutAt);
    const entry = periodTaskMap.get(key) || {
      plannedTotal: 0,
      executedTotal: 0,
      lastExecDate: '',
      lastStartedDate: '',
      dates: new Set()
    };
    entry.plannedTotal = Math.round((entry.plannedTotal + origPlannedM) * 100) / 100;
    entry.executedTotal = Math.round((entry.executedTotal + executedM) * 100) / 100;
    entry.dates.add(report.workDate);
    if ((executedM > 0 || status === 'Parcial' || status === 'Concluído') && (!entry.lastExecDate || report.workDate > entry.lastExecDate)) {
      entry.lastExecDate = report.workDate;
    }
    if ((activity.checkinAt || status === 'Iniciado') && (!entry.lastStartedDate || report.workDate > entry.lastStartedDate)) {
      entry.lastStartedDate = report.workDate;
    }
    periodTaskMap.set(key, entry);
  });

  // Resumo por disciplina
  const discOrder = checkinUniqueOptions([...CHECKIN_DISCIPLINES, ...matchedActivities.map(m => m.discipline)]);
  const byDiscipline = discOrder.map(disc => {
    const items = matchedActivities.filter(m => m.discipline === disc);
    if (!items.length) return null;
    const plannedTasks = items.reduce((s, m) => s + kpiPlannedTask(m), 0);
    const extraCount = items.filter(m => m.isExtra).length;
    const discPdfMetrics = pdfMetricsForItems(items);
    const executedTasks = discPdfMetrics.executedTasks;
    const completed = discPdfMetrics.completed;
    const partial = discPdfMetrics.partial;
    const inProgress = discPdfMetrics.inProgress;
    const notStarted = discPdfMetrics.notStarted;
    const plannedM = Math.round(items.reduce((s, m) => s + kpiPlannedM(m), 0) * 100) / 100;
    const executedM = Math.round(items.reduce((s, m) => s + m.executedM, 0) * 100) / 100;
    const discCrewByDay = new Map();
    items.forEach(m => {
      const c = Number(m.activity.actualCrew) || 0;
      if (c > 0) discCrewByDay.set(m.report.workDate, (discCrewByDay.get(m.report.workDate) || 0) + c);
    });
    const crew = isDaily
      ? items.reduce((s, m) => s + (Number(m.activity.actualCrew) || 0), 0)
      : (discCrewByDay.size ? Math.max(...discCrewByDay.values()) : 0);
    const topProblems = new Map();
    items.forEach(m => {
      if (!m.activity.problemCode) return;
      const label = checkinProblemLabel(m.activity.problemCode, m.activity.problemOther);
      topProblems.set(label, (topProblems.get(label) || 0) + 1);
    });
    const topProblemStr = [...topProblems.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${k} (${v})`).join(', ') || '—';
    return {
      discipline: disc,
      total: plannedTasks,
      extraCount,
      executedTasks,
      completed,
      partial,
      inProgress,
      notStarted,
      adherencePct: plannedTasks > 0 ? Math.round((executedTasks / plannedTasks) * 100) : (executedTasks > 0 ? 100 : 0),
      plannedM,
      executedM,
      diffM: executedM - plannedM,
      crew,
      topProblemStr
    };
  }).filter(Boolean);

  const sortedTasks = [...matchedActivities].sort((a, b) =>
    a.report.workDate.localeCompare(b.report.workDate)
    || a.discipline.localeCompare(b.discipline, 'pt-BR')
    || a.report.dh.localeCompare(b.report.dh)
    || a.report.engineer.localeCompare(b.report.engineer, 'pt-BR')
  );

  // Quadro dedicado com a justificativa/explicação de todas as atividades não executadas
  // No período (!isDaily), só entra o que teve ZERO execução no período inteiro (se já teve avanço em algum dia, é Parcial/Concluída)
  const notExecutedMap = new Map();
  sortedTasks.forEach(item => {
    const bucket = checkinActivityBucket(item.activity);
    if (bucket !== 'notStarted') return;
    const recKey = checkinActivityRecurrenceKey(item.report.dh, item.activity);
    const periodInfo = !isDaily && recKey ? periodTaskMap.get(recKey) : null;
    if (periodInfo && (periodInfo.executedTotal > 0 || periodInfo.lastStartedDate)) return;
    const groupKey = isDaily
      ? `${item.report.id}|${item.activity.id}`
      : `${recKey || item.activity.id}|${checkinSlug(item.discipline)}`;
    const entry = notExecutedMap.get(groupKey) || {
      dates: new Set(),
      dh: item.report.dh,
      discipline: item.discipline,
      engineers: new Set(),
      companies: new Set(),
      location: item.activity.location || '—',
      activityText: [item.activity.pstItem, item.activity.scheduleId, item.activity.activity].filter(Boolean).join(' · ') || '—',
      unit: item.activity.unit || 'm',
      plannedM: 0,
      status: checkinResolveMigratedStatus(item.activity, item.activity.checkinAt, item.activity.checkoutAt),
      explanations: []
    };
    entry.dates.add(item.report.workDate);
    if (item.report.engineer) entry.engineers.add(item.report.engineer);
    if (item.company) entry.companies.add(item.company);
    entry.plannedM = Math.round((entry.plannedM + (isDaily ? item.plannedM : item.origPlannedM)) * 100) / 100;
    const prob = item.activity.problemCode ? checkinProblemLabel(item.activity.problemCode, item.activity.problemOther) : '';
    const note = String(item.activity.notes || '').trim();
    const expText = [prob ? `[${prob}]` : '', note].filter(Boolean).join(' ');
    if (expText && !entry.explanations.includes(expText)) {
      entry.explanations.push(expText);
    }
    notExecutedMap.set(groupKey, entry);
  });
  const notExecutedList = [...notExecutedMap.values()].map(entry => {
    const sortedDates = [...entry.dates].sort();
    const datesLabel = sortedDates.map(d => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${d}T12:00:00`))).join(', ');
    return {
      ...entry,
      datesLabel,
      engineersLabel: [...entry.engineers].join(', ') || '—',
      companiesLabel: [...entry.companies].join(', ') || '—',
      explanationText: entry.explanations.join(' | ')
    };
  });

  // Agrupamento do detalhamento por Dia -> Disciplina
  const groupedByDay = [];
  const dayMap = new Map();
  sortedTasks.forEach(item => {
    const dateKey = item.report.workDate;
    let dayGroup = dayMap.get(dateKey);
    if (!dayGroup) {
      const weekdayName = CHECKIN_WEEKDAYS[new Date(`${dateKey}T12:00:00`).getDay()] || '';
      dayGroup = {
        date: dateKey,
        label: `${weekdayName ? `${weekdayName}, ` : ''}${checkinFormatDate(dateKey)}`,
        disciplines: new Map(),
        totalTasks: 0,
        completed: 0,
        partial: 0,
        inProgress: 0,
        notExecuted: 0,
        plannedM: 0,
        executedM: 0
      };
      dayMap.set(dateKey, dayGroup);
      groupedByDay.push(dayGroup);
    }
    const bucket = checkinActivityBucket(item.activity);
    dayGroup.totalTasks += 1;
    if (bucket === 'completed') dayGroup.completed += 1;
    else if (bucket === 'partial') dayGroup.partial += 1;
    else if (bucket === 'inProgress') dayGroup.inProgress += 1;
    else dayGroup.notExecuted += 1;
    dayGroup.plannedM = Math.round((dayGroup.plannedM + item.plannedM) * 100) / 100;
    dayGroup.executedM = Math.round((dayGroup.executedM + item.executedM) * 100) / 100;

    const discKey = item.discipline || 'Sem disciplina';
    let discGroup = dayGroup.disciplines.get(discKey);
    if (!discGroup) {
      discGroup = {
        discipline: discKey,
        items: [],
        completed: 0,
        partial: 0,
        inProgress: 0,
        notExecuted: 0,
        plannedM: 0,
        executedM: 0
      };
      dayGroup.disciplines.set(discKey, discGroup);
    }
    discGroup.items.push(item);
    if (bucket === 'completed') discGroup.completed += 1;
    else if (bucket === 'partial') discGroup.partial += 1;
    else if (bucket === 'inProgress') discGroup.inProgress += 1;
    else discGroup.notExecuted += 1;
    discGroup.plannedM = Math.round((discGroup.plannedM + item.plannedM) * 100) / 100;
    discGroup.executedM = Math.round((discGroup.executedM + item.executedM) * 100) / 100;
  });

  const nowFormatted = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date());
  const totalStartedCount = totalInProgressTasks + totalExecutedCount;
  const startedPct = totalPlannedTasks > 0 ? Math.min(100, Math.round((totalStartedCount / totalPlannedTasks) * 100)) : (totalStartedCount > 0 ? 100 : 0);

  const reportDhs = filterDh
    ? [filterDh]
    : [...new Set(matchedActivities.map(m => String(m.report.dh || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  const dhRefLabel = reportDhs.length
    ? (reportDhs.length <= 3 ? reportDhs.join(' / ') : `${reportDhs.length} DHs`)
    : 'Todos os DHs';
  const dhFileToken = reportDhs.length
    ? (reportDhs.length <= 3 ? reportDhs.map(d => d.replace(/\s+/g, '')).join('-') : 'TodosDHs')
    : 'TodosDHs';

  const reportTitle = isCheckinReport
    ? `RELATÓRIO DE CHECK-IN DIÁRIO — ${dhRefLabel} · ${checkinFormatDate(checkinSelectedDate)}`
    : isCheckoutReport
      ? `RELATÓRIO DE CHECK-OUT (FECHAMENTO DIÁRIO) — ${dhRefLabel} · ${checkinFormatDate(checkinSelectedDate)}`
      : `RELATÓRIO CONSOLIDADO DE PRODUÇÃO E CURVA S — ${dhRefLabel}`;
  const reportModeBadge = isCheckinReport
    ? '<span class="checkin-pdf-mode-badge is-checkin">CHECK-IN · ABERTURA</span>'
    : isCheckoutReport
      ? '<span class="checkin-pdf-mode-badge is-checkout">CHECK-OUT · FECHAMENTO</span>'
      : '<span class="checkin-pdf-mode-badge is-curve">CONSOLIDADO · CURVA S</span>';
  const filterSummary = [
    isDaily ? `Data: ${checkinFormatDate(checkinSelectedDate)}` : `Período: ${checkinFormatDate(startDate)} a ${checkinFormatDate(endDate)}`,
    filterDh ? `Referência: ${filterDh}` : `Referência: ${dhRefLabel}`,
    filterShift ? `Turno ${filterShift}` : 'Todos os turnos',
    filterDisc || 'Todas as disciplinas',
    filterCompany || 'Todas as empresas',
    filterEng || 'Todos os engenheiros'
  ].join(' · ');

  const shiftSuffix = filterShift ? `-${filterShift}` : '';
  const pdfFileName = isCheckinReport
    ? `Relatorio-Checkin-${dhFileToken}-${startDate}${shiftSuffix}`
    : isCheckoutReport
      ? `Relatorio-Checkout-${dhFileToken}-${startDate}${shiftSuffix}`
      : `Relatorio-CurvaS-${dhFileToken}-${startDate}-a-${endDate}${shiftSuffix}`;

  const content = `
    <div class="no-print" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:16px; padding:10px 14px; background:#f8fafc; border:1.5px solid #cbd5e1; border-radius:8px;">
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
        <span style="font-size:12px; font-weight:800; color:#334155;">TIPO DO RELATÓRIO:</span>
        <button type="button" class="button compact ${isCheckinReport ? 'button-dark' : 'button-outline'}" onclick="checkinOpenReportPDF('checkin')" style="font-size:11px; font-weight:800;">
          🟢 Check-in + Curva S (${checkinFormatDate(checkinSelectedDate)})
        </button>
        <button type="button" class="button compact button-outline" onclick="checkinOpenWeeklyCheckoutPDF()" style="font-size:11px; font-weight:800;">
          📊 Check-out (Acompanhamento Semanal)
        </button>
        <button type="button" class="button compact ${isCheckoutReport ? 'button-dark' : 'button-outline'}" onclick="checkinOpenReportPDF('checkout')" style="font-size:11px; font-weight:800;">
          📋 Detalhado Check-out + Curva S (${checkinFormatDate(checkinSelectedDate)})
        </button>
        <button type="button" class="button compact ${!isDaily ? 'button-dark' : 'button-outline'}" onclick="checkinOpenReportPDF('curve')" style="font-size:11px; font-weight:800;">
          📈 Período da Curva S (${checkinFormatDate(checkinCurveStart)} a ${checkinFormatDate(checkinCurveEnd)})
        </button>
      </div>
      <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; font-size:11px; color:#475569; font-weight:600;">
        ${isDaily ? `
          <span style="display:inline-flex; align-items:center; gap:4px;">
            Curva S:
            <button type="button" class="button compact ${checkinPdfDailyChartWindow === 'week' ? 'button-dark' : 'button-outline'}" onclick="checkinSetPdfDailyChartWindow('week', '${dailyMode}')" style="font-size:10px; padding:3px 7px;">Semana atual</button>
            <button type="button" class="button compact ${checkinPdfDailyChartWindow === '14d' ? 'button-dark' : 'button-outline'}" onclick="checkinSetPdfDailyChartWindow('14d', '${dailyMode}')" style="font-size:10px; padding:3px 7px;">14 dias</button>
          </span>
        ` : ''}
        ${isCheckinReport && settledCarryoverCount > 0 ? `
          <label style="display:inline-flex; align-items:center; gap:5px; cursor:pointer; color:#0f172a; font-weight:700;">
            <input type="checkbox" ${checkinPdfHideSettledCarryover ? 'checked' : ''} onchange="checkinTogglePdfHideSettledCarryover(this.checked, 'checkin')">
            Ocultar saldos já baixados (${settledCarryoverCount})
          </label>
        ` : ''}
        <span>📄 Arquivo: <strong style="color:#0f172a;">${esc(pdfFileName)}.pdf</strong></span>
      </div>
    </div>

    <article class="checkin-pdf-document">
      <header class="checkin-pdf-head">
        <div class="checkin-pdf-logos">
          <img src="assets/heating-cooling-logo.jpg" alt="Heating Cooling">
          <div class="checkin-pdf-logo-sep"></div>
          <img src="assets/afonso-franca-logo.png" alt="Afonso França Engenharia">
        </div>
        <div class="checkin-pdf-title-wrap">
          <small>HEATING COOLING TECNOLOGIA &amp; AFONSO FRANÇA ENGENHARIA</small>
          <h1>${esc(reportTitle)}</h1>
          <p>${esc(filterSummary)}</p>
        </div>
        <aside class="checkin-pdf-meta">
          ${reportModeBadge}
          <strong>DATA CENTER OMNIA · ${esc(dhRefLabel)}</strong>
          <span>${isCheckinReport ? 'Check-in Diário · HVAC' : isCheckoutReport ? 'Check-out Diário · HVAC' : 'Check-in / Check-out HVAC'}</span>
          <span>Emissão: ${esc(nowFormatted)}</span>
        </aside>
      </header>

      <!-- KPIS -->
      <div class="checkin-pdf-summary">
        <div class="checkin-pdf-kpi">
          <b>${totalPlannedTasks}${totalExtraTasks ? ` <small class="checkin-pdf-extra-tag">(+${totalExtraTasks} extra)</small>` : ''}</b>
          <small>Tarefas Planejadas</small>
        </div>
        ${isCheckinReport ? `
        <div class="checkin-pdf-kpi is-blue">
          <b>${totalStartedCount} (${startedPct}%)</b>
          <small>Iniciadas (${totalInProgressTasks} em and.${totalExecutedCount ? ` · ${totalCompletedTasks} concl. · ${totalPartialTasks} parc.` : ''})</small>
        </div>
        <div class="checkin-pdf-kpi ${notExecutedList.length ? 'is-red' : 'is-green'}">
          <b>${notExecutedList.length} ${notExecutedList.length === 1 ? 'tarefa' : 'tarefas'}</b>
          <small>Aguardando Início</small>
        </div>
        ` : `
        <div class="checkin-pdf-kpi is-green">
          <b>${totalExecutedCount} (${adherencePct}%)</b>
          <small>Executadas (${totalCompletedTasks} concl. · ${totalPartialTasks} parc.${totalInProgressTasks ? ` · ${totalInProgressTasks} inic.` : ''})</small>
        </div>
        <div class="checkin-pdf-kpi ${notExecutedList.length ? 'is-red' : 'is-green'}">
          <b>${notExecutedList.length} ${notExecutedList.length === 1 ? 'tarefa' : 'tarefas'}</b>
          <small>${isDaily ? 'Não Executadas no Dia' : `Não Executadas (${totalNotExecutedTasks} dia(s) plan.)`}</small>
        </div>
        `}
        <div class="checkin-pdf-kpi is-blue">
          <b>${checkinNumber(totalPlannedM)} / ${checkinNumber(totalExecutedM)}</b>
          <small>Volume Prev. / Exec.</small>
        </div>
        <div class="checkin-pdf-kpi">
          <b>${isDaily ? `${totalCrew} pessoas` : `Máx. ${peakCrew} /dia`}</b>
          <small>${isDaily ? 'Efetivo Apontado' : `Efetivo (Média ${checkinNumber(avgCrew)}/dia)`}</small>
        </div>
        <div class="checkin-pdf-kpi">
          <b>${isDaily ? `${totalPta} PTA · ${totalForklift} Emp.` : `Máx. ${peakPta} PTA · ${peakForklift} Emp.`}</b>
          <small>${isDaily ? 'Equipamentos no Dia' : 'Equipamentos (Pico Diário)'}</small>
        </div>
      </div>

      <!-- GRÁFICO CURVA S -->
      <section class="checkin-pdf-section checkin-pdf-chart-section">
        <div class="checkin-pdf-chart-head">
          <h2 class="checkin-pdf-h2 is-green">
            Curva S — ${isTasksMetric ? 'Tarefas Planejadas x Avanço Executado (Proporcional)' : 'Volume Planejado x Executado'} (${checkinFormatDate(chartStart)} a ${checkinFormatDate(chartEnd)})
          </h2>
          <div class="checkin-pdf-chart-legend">
            <span style="color:#2777c7;">● Planejado (${checkinNumber(points.at(-1)?.planned || 0, isTasksMetric ? 2 : 1)})</span>
            <span style="color:#24a269;">● Avanço Executado (${checkinNumber(points.at(-1)?.executed || 0, isTasksMetric ? 2 : 1)})</span>
          </div>
        </div>
        <svg class="checkin-pdf-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet">
          ${ticks.map(val => `<g><line x1="${left}" y1="${y(val)}" x2="${width - right}" y2="${y(val)}" stroke="#e2e8f0" stroke-width="1"/><text x="${left - 6}" y="${y(val) + 4}" text-anchor="end" fill="#64748b" font-size="9.5" font-family="Arial">${checkinNumber(val, tickDigits)}</text></g>`).join('')}
          <path d="${pathFor('planned')}" fill="none" stroke="#2777c7" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="${pathFor('executed')}" fill="none" stroke="#24a269" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
          ${points.map((pt, idx) => `<g>
            <circle cx="${x(idx)}" cy="${y(pt.planned)}" r="2.8" fill="#2777c7"/>
            <circle cx="${x(idx)}" cy="${y(pt.executed)}" r="2.8" fill="#24a269"/>
            ${dateLabelIndices.has(idx) ? `<text x="${x(idx)}" y="${height - 10}" text-anchor="middle" fill="#64748b" font-size="8.5" font-family="Arial">${new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${pt.date}T12:00:00`))}</text>` : ''}
          </g>`).join('')}
        </svg>
      </section>

      <!-- RESUMO POR DISCIPLINA -->
      <section class="checkin-pdf-section checkin-pdf-disc-section">
        <h2 class="checkin-pdf-h2 is-blue">
          Desempenho por Disciplina
        </h2>
        ${byDiscipline.length ? `
          <table class="checkin-pdf-table checkin-pdf-table-disc">
            <colgroup>
              <col style="width:11%;">
              <col style="width:9%;">
              <col style="width:7%;">
              <col style="width:7%;">
              <col style="width:8%;">
              <col style="width:11%;">
              <col style="width:11%;">
              <col style="width:8%;">
              <col style="width:7%;">
              <col style="width:21%;">
            </colgroup>
            <thead>
              <tr>
                <th class="col-left">DISCIPLINA</th>
                <th class="col-center">TAREFAS PLAN.</th>
                <th class="col-center">CONCL.</th>
                <th class="col-center">PARC.</th>
                <th class="col-center">NÃO EXEC.</th>
                <th class="col-center">AVANÇO (TAREFAS)</th>
                <th class="col-center">QTD PREV. / EXEC.</th>
                <th class="col-center">SALDO QTD</th>
                <th class="col-center">${isDaily ? 'EFETIVO' : 'EFET. (PICO/DIA)'}</th>
                <th class="col-left">OBSERVAÇÕES / MOTIVOS</th>
              </tr>
            </thead>
            <tbody>
              ${byDiscipline.map(d => `
                <tr>
                  <td class="col-left" style="font-weight:800;">${esc(d.discipline)}</td>
                  <td class="col-center" style="font-weight:700;">${d.total}${d.extraCount ? ` (+${d.extraCount})` : ''}</td>
                  <td class="col-center" style="color:#15803d; font-weight:800;">${d.completed}</td>
                  <td class="col-center" style="color:#b45309; font-weight:700;">${d.partial}${d.inProgress ? `<br><small style="color:#1d4ed8; font-weight:700;">+${d.inProgress} inic.</small>` : ''}</td>
                  <td class="col-center" style="color:${d.notStarted ? '#b91c1c' : '#64748b'}; font-weight:${d.notStarted ? '700' : '400'};">${d.notStarted}</td>
                  <td class="col-center" style="font-weight:800; color:${d.adherencePct >= 100 ? '#15803d' : '#0f172a'};">${checkinNumber(d.executedTasks, 2)} (${d.adherencePct}%)</td>
                  <td class="col-center">${checkinNumber(d.plannedM)} / ${checkinNumber(d.executedM)}</td>
                  <td class="col-center" style="font-weight:700; color:${d.diffM < 0 ? '#b91c1c' : '#15803d'};">${d.diffM > 0 ? '+' : ''}${checkinNumber(d.diffM)}</td>
                  <td class="col-center">${d.crew}</td>
                  <td class="col-left">${esc(d.topProblemStr)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : `<p style="font-size:11px; color:#64748b;">Nenhuma atividade registrada neste período.</p>`}
      </section>

      <!-- JUSTIFICATIVA DAS ATIVIDADES NÃO EXECUTADAS / NÃO INICIADAS -->
      <section class="checkin-pdf-section checkin-pdf-not-exec-section">
        <h2 class="checkin-pdf-h2" style="border-left-color:#dc2626; color:#991b1b;">
          ${isCheckinReport
      ? `Atividades Não Iniciadas no Check-in (${notExecutedList.length})`
      : `Justificativa das Atividades Não Executadas (${notExecutedList.length})`}
        </h2>
        ${notExecutedList.length ? `
          <table class="checkin-pdf-table">
            <colgroup>
              <col style="width:10%;">
              <col style="width:10%;">
              <col style="width:13%;">
              <col style="width:26%;">
              <col style="width:7%;">
              <col style="width:9%;">
              <col style="width:25%;">
            </colgroup>
            <thead>
              <tr>
                <th class="col-center">DATA(S) / DH</th>
                <th class="col-left">DISCIPLINA</th>
                <th class="col-left">ENG. / EMPRESA</th>
                <th class="col-left">LOCAL / ATIVIDADE</th>
                <th class="col-center">PREV.</th>
                <th class="col-center">STATUS</th>
                <th class="col-left">EXPLICAÇÃO / MOTIVO</th>
              </tr>
            </thead>
            <tbody>
              ${notExecutedList.map(item => `
                <tr class="is-not-executed">
                  <td class="col-center" style="font-weight:700;">${esc(item.datesLabel)}<br><small style="color:#475569;">${esc(item.dh)}</small></td>
                  <td class="col-left" style="font-weight:800;">${esc(item.discipline)}</td>
                  <td class="col-left"><strong>${esc(item.engineersLabel)}</strong><br><small style="color:#475569;">${esc(item.companiesLabel)}</small></td>
                  <td class="col-left"><strong>${esc(item.location)}</strong><br><span style="color:#334155;">${esc(item.activityText)}</span></td>
                  <td class="col-center" style="font-weight:700;">${checkinNumber(item.plannedM)} ${esc(item.unit)}</td>
                  <td class="col-center"><span class="checkin-pdf-status is-pending">${esc(item.status)}</span></td>
                  <td class="col-left" style="color:${item.explanationText ? '#991b1b' : '#64748b'}; font-weight:${item.explanationText ? '700' : '400'}; font-style:${item.explanationText ? 'normal' : 'italic'};">${esc(item.explanationText || 'Sem justificativa informada no diário.')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : `<div style="padding:10px 12px; background:#ecfdf5; border:1px solid #a7f3d0; border-radius:6px; color:#047857; font-size:10px; font-weight:700;">${isCheckinReport ? '✓ Todas as atividades programadas deste recorte já foram iniciadas.' : '✓ Todas as atividades programadas deste recorte foram executadas.'}</div>`}
      </section>

      <!-- DETALHAMENTO SEPARADO POR DIA E DISCIPLINA -->
      <section class="checkin-pdf-section checkin-pdf-tasks-section">
        <h2 class="checkin-pdf-h2 is-dark">
          Detalhamento por Dia e Disciplina (${sortedTasks.length} ${sortedTasks.length === 1 ? 'registro' : 'registros'})
        </h2>
        ${groupedByDay.length ? groupedByDay.map(dayGroup => {
        const orderedDiscs = [...dayGroup.disciplines.values()].sort((a, b) => {
          const idxA = discOrder.indexOf(a.discipline);
          const idxB = discOrder.indexOf(b.discipline);
          return (idxA < 0 ? 99 : idxA) - (idxB < 0 ? 99 : idxB) || a.discipline.localeCompare(b.discipline, 'pt-BR');
        });
        return `
            <div class="checkin-pdf-day-block">
              <div class="checkin-pdf-day-head">
                <strong>📅 ${esc(dayGroup.label)}</strong>
                <span>${dayGroup.completed} concl. · ${dayGroup.partial} parc.${dayGroup.inProgress ? ` · ${dayGroup.inProgress} inic.` : ''} · ${dayGroup.notExecuted} não exec. · Prev: ${checkinNumber(dayGroup.plannedM)} / Exec: ${checkinNumber(dayGroup.executedM)}</span>
              </div>
              <table class="checkin-pdf-table checkin-pdf-table-tasks">
                <colgroup>
                  <col style="width:7%;">
                  <col style="width:11%;">
                  <col style="width:27%;">
                  <col style="width:7.5%;">
                  <col style="width:4.5%;">
                  <col style="width:6%;">
                  <col style="width:6%;">
                  <col style="width:5.5%;">
                  <col style="width:10.5%;">
                  <col style="width:15%;">
                </colgroup>
                <thead>
                  <tr>
                    <th class="col-center">DH / TURNO</th>
                    <th class="col-left">ENG. / EMPRESA</th>
                    <th class="col-left">LOCAL / ATIVIDADE</th>
                    <th class="col-center">INÍCIO / FIM</th>
                    <th class="col-center">EFET.</th>
                    <th class="col-center">PREV.</th>
                    <th class="col-center">EXEC.</th>
                    <th class="col-center">SALDO</th>
                    <th class="col-center">STATUS</th>
                    <th class="col-left">OBSERVAÇÕES</th>
                  </tr>
                </thead>
                <tbody>
                  ${orderedDiscs.map(discGroup => `
                    <tr class="checkin-pdf-disc-row">
                      <td colspan="10">
                        <div class="checkin-pdf-disc-row-inner">
                          <strong>${esc(discGroup.discipline)}</strong>
                          <span>${discGroup.items.length} ${discGroup.items.length === 1 ? 'atividade' : 'atividades'} · ${discGroup.completed} concl. · ${discGroup.partial} parc.${discGroup.inProgress ? ` · ${discGroup.inProgress} inic.` : ''} · ${discGroup.notExecuted} não exec. · Prev: ${checkinNumber(discGroup.plannedM)} / Exec: ${checkinNumber(discGroup.executedM)}</span>
                        </div>
                      </td>
                    </tr>
                    ${discGroup.items.map(({ report, activity, shift, company, isExtra, isCarryover, carryoverAddedM, plannedM, executedM }) => {
          const prob = activity.problemCode ? checkinProblemLabel(activity.problemCode, activity.problemOther) : '';
          const obs = [prob ? `[${prob}]` : '', activity.notes || ''].filter(Boolean).join(' ') || '—';
          const startTimeStr = checkinFormatTime(activity.checkinAt);
          const endTimeStr = checkinFormatTime(activity.checkoutAt);
          const currentStatus = checkinResolveMigratedStatus(activity, activity.checkinAt, activity.checkoutAt);
          const bucket = checkinActivityBucket(activity);
          const rowDiff = Math.round((executedM - plannedM) * 100) / 100;
          const unit = activity.unit || 'm';
          const carryBadgeHtml = isCarryover
            ? `<span class="checkin-pdf-badge-carry">SALDO</span> `
            : (carryoverAddedM > 0 ? `<span class="checkin-pdf-badge-carry">+SALDO ${checkinNumber(carryoverAddedM)}</span> ` : '');
          const recKey = checkinActivityRecurrenceKey(report.dh, activity);
          const periodInfo = !isDaily && recKey ? periodTaskMap.get(recKey) : null;
          let periodNoteHtml = '';
          if (periodInfo && periodInfo.dates.size > 1 && bucket !== 'completed') {
            const completedLater = periodInfo.plannedTotal > 0 && periodInfo.executedTotal >= periodInfo.plannedTotal;
            if (completedLater && periodInfo.lastExecDate && periodInfo.lastExecDate > report.workDate) {
              const shortLastDate = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${periodInfo.lastExecDate}T12:00:00`));
              periodNoteHtml = `<br><span class="checkin-pdf-status-note is-done">✓ Concl. em ${shortLastDate}</span>`;
            } else if (periodInfo.lastExecDate && periodInfo.lastExecDate > report.workDate) {
              const shortLastDate = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${periodInfo.lastExecDate}T12:00:00`));
              periodNoteHtml = `<br><span class="checkin-pdf-status-note is-partial">↗ Parcial em ${shortLastDate}</span>`;
            } else if (periodInfo.lastStartedDate && periodInfo.lastStartedDate > report.workDate) {
              const shortStartDate = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(`${periodInfo.lastStartedDate}T12:00:00`));
              periodNoteHtml = `<br><span class="checkin-pdf-status-note is-prog">↗ Iniciada em ${shortStartDate}</span>`;
            }
          }
          const statusClass = bucket === 'completed'
            ? 'is-done'
            : bucket === 'partial'
              ? 'is-partial'
              : (bucket === 'inProgress' || currentStatus === 'Iniciado')
                ? 'is-in-progress'
                : 'is-pending';
          return `
                      <tr class="${bucket === 'notStarted' ? 'is-not-executed' : ''}">
                        <td class="col-center" style="font-weight:700;">${esc(report.dh)}<br><small style="color:${shift === 'Noturno' ? '#1e3a8a' : '#b45309'}; font-weight:700;">${shift === 'Noturno' ? 'Noturno' : 'Diurno'}</small></td>
                        <td class="col-left"><strong>${esc(report.engineer)}</strong><br><small style="color:#475569;">${esc(company || '—')}</small></td>
                        <td class="col-left">${isExtra ? `<span class="checkin-pdf-badge-extra">EXTRA</span> ` : ''}${carryBadgeHtml}<strong>${esc(activity.location || '—')}</strong><br><span style="color:#334155;">${esc([activity.pstItem, activity.scheduleId, activity.activity].filter(Boolean).join(' · '))}</span></td>
                        <td class="col-center">${esc(startTimeStr)}<br><small style="color:#475569;">→ ${esc(endTimeStr)}</small></td>
                        <td class="col-center">${Number(activity.actualCrew || 0) || '—'}</td>
                        <td class="col-center">${checkinNumber(plannedM)} ${esc(unit)}</td>
                        <td class="col-center" style="font-weight:800;">${checkinNumber(executedM)} ${esc(unit)}</td>
                        <td class="col-center" style="font-weight:800; color:${rowDiff < 0 ? '#b91c1c' : '#15803d'};">${rowDiff > 0 ? '+' : ''}${checkinNumber(rowDiff)} ${esc(unit)}</td>
                        <td class="col-center"><span class="checkin-pdf-status ${statusClass}">${esc(currentStatus)}</span>${periodNoteHtml}</td>
                        <td class="col-left" style="color:${prob && bucket !== 'completed' ? '#b91c1c' : '#334155'}; font-weight:${prob && bucket !== 'completed' ? '700' : '400'};">${esc(obs)}</td>
                      </tr>
                    `;
        }).join('')}
                  `).join('')}
                </tbody>
              </table>
            </div>
          `;
      }).join('') : `<div style="padding:20px; text-align:center; color:#64748b; border:1px dashed #cbd5e1; border-radius:6px;">Nenhuma tarefa encontrada para este filtro.</div>`}
      </section>

      <!-- ASSINATURAS -->
      <div class="checkin-pdf-signatures">
        <div>
          <div class="checkin-pdf-sig-line"></div>
          <strong>HEATING COOLING TECNOLOGIA</strong>
          <span>Engenharia de Campo / Produção HVAC</span>
        </div>
        <div>
          <div class="checkin-pdf-sig-line"></div>
          <strong>COORDENAÇÃO / FISCALIZAÇÃO</strong>
          <span>Acompanhamento e Controle de Planejamento</span>
        </div>
      </div>

      <footer class="checkin-pdf-footer">
        <span>Heating Cooling Tecnologia · Data Center Omnia (DC01) · ${isCheckinReport ? 'Check-in Diário' : isCheckoutReport ? 'Check-out / Fechamento Diário' : 'Check-in &amp; Curva S'}</span>
        <span>Emitido em ${esc(nowFormatted)}</span>
      </footer>
    </article>
  `;

  modal(`
    <div style="padding:0;">
      <div class="modal-head no-print" style="padding:14px 20px; background:#0f172a; color:#ffffff; display:flex; justify-content:space-between; align-items:center;">
        <div>
          <h3 style="margin:0; font-size:15px; font-weight:900; color:#ffffff;">
            📄 Relatório em PDF · ${isCheckinReport ? 'Check-in Diário' : isCheckoutReport ? 'Check-out / Fechamento Diário' : 'Consolidado &amp; Curva S'}
          </h3>
          <p style="margin:2px 0 0; font-size:11px; color:#94a3b8;">
            Escolha "Check-in do Dia", "Check-out / Fechamento" ou "Período da Curva S" abaixo e clique em "Imprimir / Salvar em PDF".
          </p>
        </div>
        <div style="display:flex; gap:8px;">
          <button type="button" class="button button-green" onclick="checkinPrintReportPDF('${esc(pdfFileName)}')" style="font-weight:800; font-size:12px; padding:8px 16px;">
            🖨️ Imprimir / Salvar em PDF
          </button>
          <button type="button" class="button button-outline" onclick="closeModal()" style="background:transparent; color:#ffffff; border-color:#475569; font-size:12px; padding:8px 14px;">
            ✕ Fechar
          </button>
        </div>
      </div>
      <div class="modal-body report-preview" style="padding:20px; background:#e2e8f0; max-height:calc(85vh - 70px); overflow:auto;">
        ${content}
      </div>
      <div class="modal-foot no-print" style="padding:12px 20px; background:#ffffff; border-top:1px solid #cbd5e1; display:flex; justify-content:space-between; align-items:center;">
        <span style="font-size:11px; color:#64748b; font-weight:600;">
          Dica: Na janela de impressão, selecione <strong>"Salvar como PDF"</strong> em orientação <strong>Paisagem (Landscape)</strong>.
        </span>
        <div style="display:flex; gap:8px;">
          <button type="button" class="button button-outline" onclick="closeModal()">Fechar</button>
          <button type="button" class="button button-green" onclick="checkinPrintReportPDF('${esc(pdfFileName)}')" style="font-weight:800;">
            🖨️ Imprimir / Salvar em PDF
          </button>
        </div>
      </div>
    </div>
  `, 'modal-paper');

  const backdrop = document.querySelector('.modal-backdrop');
  if (backdrop) {
    backdrop.classList.add('print-area', 'checkin-print-area');
  }
}

function checkinIsoWeekNumber(dateStr) {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '').slice(0, 10))
    ? String(dateStr).slice(0, 10)
    : checkinToday();
  const d = new Date(`${base}T12:00:00Z`);
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
}

function checkinOpenWeeklyCheckoutPDF() {
  checkinSyncFiltersFromDom();

  // Captura rascunhos visíveis na tela se estiver no diário
  document.querySelectorAll('[data-report-card]').forEach(card => {
    const repId = card.dataset.reportCard;
    const captured = checkinCaptureReport(repId);
    if (captured) {
      const idx = checkinReports.findIndex(r => r.id === repId);
      if (idx >= 0) checkinReports[idx] = captured;
    }
  });

  const anchorDate = checkinSelectedDate || checkinToday();
  const { start: weekStart, end: weekEnd } = checkinWeekBounds(anchorDate);
  const weekNum = checkinIsoWeekNumber(anchorDate);

  const filterDh = checkinDhFilter;
  const filterArea = checkinAreaFilter;
  const filterDisc = checkinDisciplineFilter;
  const filterShift = checkinShiftFilter;
  const filterCompany = checkinCompanyFilter;
  const filterEng = checkinEngineerFilter;

  const weekReports = checkinReports.filter(report =>
    report.workDate >= weekStart && report.workDate <= weekEnd
    && checkinEngineerMatchesFilter(report.engineer, filterEng)
    && (!filterDh || report.dh === filterDh)
  );

  // Verifica se há apontamentos no domingo para decidir entre Seg–Sáb (padrão) ou Seg–Dom
  let hasSundayData = false;
  const dhGroups = new Map();

  weekReports.forEach(report => {
    const dhName = String(report.dh || 'Sem DH').trim();
    (report.activities || []).forEach(activity => {
      const actDiscipline = checkinCurveActivityDiscipline(report, activity) || 'Sem disciplina';
      const actShift = checkinGetActivityShift(report, activity);
      const actCompany = checkinGetActivityCompany(report, activity, { onlyWhenStarted: true });
      const actArea = checkinExtractAreaLabel(report, activity);

      if (filterDisc && actDiscipline !== filterDisc) return;
      if (filterShift && actShift !== filterShift) return;
      if (filterCompany && actCompany !== filterCompany) return;
      if (filterArea && actArea !== filterArea) return;

      const isExtra = checkinIsExtraActivity(activity);
      const isCarry = checkinIsCarryoverActivity(activity);
      const origPlanned = checkinActivityOriginalPlannedMeters(activity);
      const carryPlanned = isCarry ? checkinParseNumber(activity.plannedMeters) : 0;
      const executed = checkinParseNumber(activity.executedMeters);
      if (activity.carryoverDismissed && executed === 0 && !activity.checkinAt && !activity.checkoutAt) return;
      if (origPlanned === 0 && carryPlanned === 0 && executed === 0 && !activity.checkinAt && !activity.checkoutAt && !activity.problemCode) return;

      if (report.workDate === weekEnd) hasSundayData = true;

      const dhEntry = dhGroups.get(dhName) || {
        dh: dhName,
        rows: new Map(),
        disciplines: new Map()
      };

      const recKey = checkinActivityRecurrenceKey(dhName, activity) || `${dhName}|${activity.id}`;
      const rowKey = `${actDiscipline}|${recKey}`;
      const unit = activity.unit || 'm';

      const row = dhEntry.rows.get(rowKey) || {
        key: rowKey,
        discipline: actDiscipline,
        location: String(activity.location || '').trim() || actArea || dhName,
        activity: String(activity.activity || '').trim() || 'Atividade sem descrição',
        unit,
        days: new Map(),
        totalPlanned: 0,
        totalExecuted: 0,
        hasExtra: false,
        hasCarryover: false
      };
      if (!row.location && activity.location) row.location = String(activity.location).trim();
      if ((!row.activity || row.activity === 'Atividade sem descrição') && activity.activity) {
        row.activity = String(activity.activity).trim();
      }
      if (isExtra) row.hasExtra = true;
      if (isCarry) row.hasCarryover = true;

      const dayCell = row.days.get(report.workDate) || {
        date: report.workDate,
        planned: 0,
        carryPlanned: 0,
        hasCarryover: false,
        executed: 0,
        reasons: [],
        suspended: false,
        incompleteStatus: '',
        isExtra: false
      };
      dayCell.planned = Math.round((dayCell.planned + origPlanned) * 100) / 100;
      if (isCarry) {
        dayCell.hasCarryover = true;
        dayCell.carryPlanned = Math.round((dayCell.carryPlanned + carryPlanned) * 100) / 100;
      }
      dayCell.executed = Math.round((dayCell.executed + executed) * 100) / 100;
      if (isExtra) dayCell.isExtra = true;
      const resolvedStatus = checkinResolveMigratedStatus(activity, activity.checkinAt, activity.checkoutAt);
      if (resolvedStatus === 'Suspenso') dayCell.suspended = true;
      if (resolvedStatus === 'Parcial' || resolvedStatus === 'Não executado' || resolvedStatus === 'Suspenso') {
        dayCell.incompleteStatus = resolvedStatus;
      }

      const probText = activity.problemCode ? checkinProblemLabel(activity.problemCode, activity.problemOther) : '';
      const noteText = String(activity.notes || '').trim();
      const combinedReason = [probText, noteText].filter(Boolean).join(' — ');
      if (combinedReason && !dayCell.reasons.includes(combinedReason)) {
        dayCell.reasons.push(combinedReason);
      }

      row.days.set(report.workDate, dayCell);
      row.totalPlanned = Math.round((row.totalPlanned + origPlanned) * 100) / 100;
      row.totalExecuted = Math.round((row.totalExecuted + executed) * 100) / 100;
      dhEntry.rows.set(rowKey, row);

      const discKey = `${actDiscipline}|${unit}`;
      const discTotals = dhEntry.disciplines.get(discKey) || {
        discipline: actDiscipline,
        planned: 0,
        executed: 0,
        unit
      };
      discTotals.planned = Math.round((discTotals.planned + origPlanned) * 100) / 100;
      discTotals.executed = Math.round((discTotals.executed + executed) * 100) / 100;
      dhEntry.disciplines.set(discKey, discTotals);

      dhGroups.set(dhName, dhEntry);
    });
  });

  const dayCount = hasSundayData ? 7 : 6;
  const shortDayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const weekDays = Array.from({ length: dayCount }, (_, idx) => {
    const date = checkinDateOffset(weekStart, idx);
    const dt = new Date(`${date}T12:00:00`);
    const label = `${shortDayNames[dt.getDay()]} ${String(dt.getDate()).padStart(2, '0')}`;
    return { date, label, isAnchor: date === anchorDate, isFuture: date > anchorDate };
  });

  const discOrder = disc => {
    const i = CHECKIN_DISCIPLINES.indexOf(disc);
    return i >= 0 ? i : 99;
  };

  const sortedDhs = [...dhGroups.values()].sort((a, b) =>
    a.dh.localeCompare(b.dh, 'pt-BR', { numeric: true })
  );

  const dhRefLabel = filterDh
    ? filterDh
    : sortedDhs.length
      ? (sortedDhs.length <= 3 ? sortedDhs.map(d => d.dh).join(' / ') : `${sortedDhs.length} DHs`)
      : 'Todos os DHs';
  const dhFileToken = filterDh
    ? filterDh.replace(/\s+/g, '')
    : sortedDhs.length
      ? (sortedDhs.length <= 3 ? sortedDhs.map(d => d.dh.replace(/\s+/g, '')).join('-') : 'TodosDHs')
      : 'TodosDHs';

  const shiftSuffix = filterShift ? `-${filterShift}` : '';
  const pdfFileName = `Acompanhamento-Checkout-Semanal-${dhFileToken}-S${String(weekNum).padStart(2, '0')}-${anchorDate}${shiftSuffix}`;

  const activeFilters = [
    filterShift ? `Turno ${filterShift}` : '',
    filterDisc || '',
    filterCompany || '',
    filterEng || '',
    filterArea || ''
  ].filter(Boolean).join(' · ');

  const nowFormatted = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date());

  const dhPagesHtml = sortedDhs.length ? sortedDhs.map((dhEntry, dhIdx) => {
    const rows = [...dhEntry.rows.values()].sort((a, b) => {
      const dDiff = discOrder(a.discipline) - discOrder(b.discipline);
      if (dDiff !== 0) return dDiff;
      const dName = a.discipline.localeCompare(b.discipline, 'pt-BR');
      if (dName !== 0) return dName;
      const locDiff = a.location.localeCompare(b.location, 'pt-BR', { numeric: true });
      if (locDiff !== 0) return locDiff;
      return a.activity.localeCompare(b.activity, 'pt-BR', { numeric: true });
    });

    const discCards = [...dhEntry.disciplines.values()]
      .filter(dc => dc.planned > 0 || dc.executed > 0)
      .sort((a, b) => discOrder(a.discipline) - discOrder(b.discipline) || a.discipline.localeCompare(b.discipline, 'pt-BR') || a.unit.localeCompare(b.unit, 'pt-BR'));
    const discUnitCounts = new Map();
    discCards.forEach(dc => discUnitCounts.set(dc.discipline, (discUnitCounts.get(dc.discipline) || 0) + 1));

    // Numera cada tarefa do DH (1..N) para vincular com as justificativas fora da tabela
    rows.forEach((row, i) => { row.taskNum = i + 1; });

    // Mapeia desvios até a data selecionada agrupados pelo MESMO número da tarefa na tabela
    const taskDeviations = [];
    const taskHasDeviationSet = new Set();
    rows.forEach(row => {
      const missedDays = [];
      weekDays.forEach(day => {
        if (day.date > anchorDate) return;
        const cell = row.days.get(day.date);
        if (!cell) return;
        const isShortfall = (cell.planned > 0 && cell.executed < cell.planned)
          || cell.suspended
          || (cell.planned === 0 && Boolean(cell.incompleteStatus));
        if (!isShortfall) return;
        const dayPct = cell.planned > 0 ? Math.round((cell.executed / cell.planned) * 100) : null;
        missedDays.push({
          dayLabel: day.label,
          date: day.date,
          planned: cell.planned,
          executed: cell.executed,
          pct: dayPct,
          isExtra: cell.isExtra,
          statusLabel: cell.incompleteStatus || (cell.suspended ? 'Suspenso' : ''),
          reason: cell.reasons.length ? cell.reasons.join(' | ') : ''
        });
      });
      if (missedDays.length) {
        taskHasDeviationSet.add(row.taskNum);
        taskDeviations.push({
          taskNum: row.taskNum,
          discipline: row.discipline,
          location: row.location,
          activity: row.activity,
          unit: row.unit,
          missedDays
        });
      }
    });

    const dhCodeTitle = dhEntry.dh.replace(/^DH\s+0?/i, m => m.replace(/\s+/g, ''));
    const multiDhLabel = sortedDhs.length > 1 ? `DH ${dhIdx + 1} de ${sortedDhs.length} · ` : '';
    const isCompactDh = rows.length <= 8 && taskDeviations.length <= 4;
    let lastRenderedDisc = '';

    const tbodyHtml = rows.map(row => {
      const isNewDisc = row.discipline !== lastRenderedDisc;
      lastRenderedDisc = row.discipline;
      const carryTarget = row.hasCarryover
        ? Math.round(Math.max(0, ...weekDays.map(d => row.days.get(d.date)?.carryPlanned || 0)) * 100) / 100
        : 0;
      const effectiveTarget = row.totalPlanned > 0 ? row.totalPlanned : carryTarget;
      const pct = effectiveTarget > 0 ? Math.round((row.totalExecuted / effectiveTarget) * 100) : null;
      const hasDev = taskHasDeviationSet.has(row.taskNum);

      const dayCellsHtml = weekDays.map(day => {
        const cell = row.days.get(day.date);
        if (!cell || (cell.planned === 0 && cell.carryPlanned === 0 && cell.executed === 0)) {
          return `<td class="cw-num ${day.isAnchor ? 'is-anchor-col' : ''}"><span class="cw-dash">—</span></td>`;
        }
        let execHtml = '';
        if (day.isFuture && cell.executed === 0) {
          execHtml = `<span class="cw-exec is-future">—</span>`;
        } else {
          let cls = 'is-neutral';
          if (cell.planned > 0 && cell.executed >= cell.planned) cls = 'is-ok';
          else if (cell.planned > 0 && cell.executed > 0 && cell.executed < cell.planned) cls = 'is-partial';
          else if (cell.planned > 0 && cell.executed === 0 && !day.isFuture) cls = 'is-miss';
          else if (cell.planned === 0 && cell.hasCarryover && cell.executed > 0) {
            cls = (cell.carryPlanned > 0 && cell.executed >= cell.carryPlanned) ? 'is-ok' : 'is-partial';
          } else if (cell.planned === 0 && cell.hasCarryover && cell.executed === 0 && !day.isFuture) {
            cls = 'is-miss';
          } else if (cell.planned === 0 && cell.executed > 0) cls = cell.incompleteStatus ? 'is-partial' : 'is-extra';
          execHtml = `<span class="cw-exec ${cls}">${checkinNumber(cell.executed)}</span>`;
        }
        const cellPct = cell.planned > 0 && !(day.isFuture && cell.executed === 0)
          ? Math.round((cell.executed / cell.planned) * 100)
          : null;
        const planHtml = cell.planned > 0
          ? `<span class="cw-plan">P: ${checkinNumber(cell.planned)}${cellPct !== null ? ` · ${cellPct}%` : ''}${cell.isExtra ? ' <em class="cw-extra-tag">Extra</em>' : ''}</span>`
          : cell.hasCarryover
            ? `<span class="cw-plan is-carry-label">Saldo${cell.carryPlanned > 0 ? `: ${checkinNumber(cell.carryPlanned)}` : ''}</span>`
            : `<span class="cw-plan is-extra-label">Extra</span>`;

        return `<td class="cw-num ${day.isAnchor ? 'is-anchor-col' : ''}">${execHtml}${planHtml}</td>`;
      }).join('');

      let pctBadgeHtml = '<span class="cw-pct-badge is-neutral">—</span>';
      if (pct !== null) {
        const pctCls = pct >= 100 ? 'is-ok' : (pct > 0 ? 'is-partial' : 'is-miss');
        pctBadgeHtml = `<span class="cw-pct-badge ${pctCls}">${pct}%</span>`;
      } else if (row.hasCarryover) {
        pctBadgeHtml = `<span class="cw-pct-badge is-carry">Saldo</span>`;
      } else if (row.totalExecuted > 0) {
        pctBadgeHtml = `<span class="cw-pct-badge is-extra">Extra</span>`;
      }

      return `
        <tr class="${isNewDisc ? 'cw-disc-start' : ''}">
          <td class="cw-idx-col"><span class="cw-task-num ${hasDev ? 'has-dev' : ''}">${row.taskNum}</span></td>
          <td class="cw-disc-col"><strong>${esc(row.discipline)}</strong></td>
          <td class="cw-act-col"><strong>${esc(row.location)}</strong><span class="cw-sep"> · </span><span class="cw-act-desc">${esc(row.activity)}</span></td>
          <td class="cw-unit-col"><span>${esc(row.unit)}</span></td>
          ${dayCellsHtml}
          <td class="cw-total-col">
            <strong class="cw-total-exec">${checkinNumber(row.totalExecuted)} ${esc(row.unit)}</strong>
            <span class="cw-plan">${row.totalPlanned > 0 ? `P: ${checkinNumber(row.totalPlanned)} ${esc(row.unit)}` : (row.hasCarryover ? (carryTarget > 0 ? `Saldo: ${checkinNumber(carryTarget)} ${esc(row.unit)}` : 'Saldo (sem. ant.)') : 'Extra (s/ meta)')}</span>
          </td>
          <td class="cw-pct-col">${pctBadgeHtml}</td>
        </tr>
      `;
    }).join('');

    const deviationsHtml = `
      <section class="cw-deviations-box ${taskDeviations.length ? '' : 'is-all-ok'}">
        <div class="cw-deviations-head">
          <strong>${taskDeviations.length ? `Justificativas de não atendimento ao planejado (${taskDeviations.length} ${taskDeviations.length === 1 ? 'tarefa' : 'tarefas'})` : '✓ Aderência ao planejado'}</strong>
          <span>Mesmo nº da tarefa na tabela · Referência até ${checkinFormatDate(anchorDate)}</span>
        </div>
        ${taskDeviations.length ? `
          <div class="cw-deviations-grid">
            ${taskDeviations.map(dev => `
              <div class="cw-dev-item">
                <span class="cw-dev-badge">${dev.taskNum}</span>
                <div class="cw-dev-body">
                  <div class="cw-dev-title">
                    <strong>${esc(dev.location)}</strong> <span class="cw-dev-act">· ${esc(dev.activity)}</span>
                  </div>
                  <div class="cw-dev-days">
                    ${dev.missedDays.map(md => `
                      <div class="cw-dev-day-line">
                        <span class="cw-dev-day-tag">${esc(md.dayLabel)}</span>
                        <span class="cw-dev-qty">${md.planned > 0
        ? `${checkinNumber(md.executed)} / ${checkinNumber(md.planned)} ${esc(dev.unit)} (${md.pct}%)`
        : `${checkinNumber(md.executed)} ${esc(dev.unit)}${md.statusLabel ? ` · ${esc(md.statusLabel)}` : ''}`}</span>
                        ${md.isExtra ? '<span class="cw-dev-extra-tag">Extra</span>' : ''}
                        <span class="cw-dev-reason ${md.reason ? '' : 'is-empty'}">${md.reason ? esc(md.reason) : 'Motivo não informado no check-out'}</span>
                      </div>
                    `).join('')}
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        ` : `
          <p class="cw-dev-ok-msg">Todas as atividades com meta planejada até ${checkinFormatDate(anchorDate)} atingiram 100% do volume planejado.</p>
        `}
      </section>
    `;

    return `
      <article class="checkin-weekly-page ${isCompactDh ? 'is-compact-dh' : ''}">
        <svg class="cw-wave-decor" viewBox="0 0 420 140" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0,140 L0,18 C48,68 94,116 168,140 Z" fill="#1b355c"/>
          <path d="M0,140 L0,46 C42,88 86,122 146,140 Z" fill="#7c2130" opacity="0.92"/>
          <path d="M22,140 C98,92 182,78 278,108 C332,125 376,134 420,136" fill="none" stroke="#cbd5e1" stroke-width="1.2"/>
          <path d="M40,140 C114,98 194,86 286,114 C338,130 380,136 420,138" fill="none" stroke="#cbd5e1" stroke-width="1"/>
          <path d="M62,140 C130,104 208,94 296,120 C344,134 384,138 420,140" fill="none" stroke="#e2e8f0" stroke-width="1"/>
        </svg>

        <header class="cw-head">
          <div class="cw-head-left">
            <div class="cw-logo-box">
              <img src="assets/heating-cooling-logo.jpg" alt="Heating Cooling">
            </div>
            <div class="cw-title-block">
              <span class="cw-kicker">SEMANA ${String(weekNum).padStart(2, '0')} · ACOMPANHAMENTO CHECK-OUT SEMANAL</span>
              <h1>${esc(dhCodeTitle)} <span class="cw-dot">·</span> semana</h1>
              <span class="cw-subtitle">${multiDhLabel}${checkinFormatDate(weekStart)} a ${checkinFormatDate(weekDays[weekDays.length - 1].date)} · Posição em ${checkinFormatDate(anchorDate)}${activeFilters ? ` · ${esc(activeFilters)}` : ''}</span>
            </div>
          </div>
          <div class="cw-kpi-cards">
            ${discCards.map(dc => {
      const hasMultiUnits = (discUnitCounts.get(dc.discipline) || 0) > 1;
      const dcLabel = hasMultiUnits ? `${dc.discipline} (${dc.unit})` : dc.discipline;
      const dcPct = dc.planned > 0 ? Math.round((dc.executed / dc.planned) * 100) : null;
      const dcPctCls = dcPct === null ? 'is-extra' : (dcPct >= 100 ? 'is-ok' : (dcPct > 0 ? 'is-partial' : 'is-miss'));
      const dcSubHtml = dcPct !== null
        ? `Plan. ${checkinNumber(dc.planned)} ${esc(dc.unit)} · <strong class="cw-kpi-pct ${dcPctCls}">${dcPct}%</strong>`
        : `Extra (sem meta)`;
      return `
                <div class="cw-kpi-card">
                  <span class="cw-kpi-label">${esc(dcLabel)}</span>
                  <strong class="cw-kpi-value">${checkinNumber(dc.executed)} ${esc(dc.unit)}</strong>
                  <small class="cw-kpi-sub">${dcSubHtml}</small>
                </div>
              `;
    }).join('')}
          </div>
        </header>

        <div class="cw-table-wrap">
          <table class="cw-table ${hasSundayData ? 'has-sunday' : ''}">
            <thead>
              <tr>
                <th class="cw-th-idx">#</th>
                <th class="cw-th-disc">Disciplina</th>
                <th class="cw-th-act">Local · atividade</th>
                <th class="cw-th-unit">Unid.</th>
                ${weekDays.map(day => `<th class="cw-th-day ${day.isAnchor ? 'is-anchor-col' : ''}">${esc(day.label)}</th>`).join('')}
                <th class="cw-th-total">Total</th>
                <th class="cw-th-pct">% Exec.</th>
              </tr>
            </thead>
            <tbody>
              ${tbodyHtml}
            </tbody>
          </table>
        </div>

        ${deviationsHtml}

        <footer class="cw-footer">
          <span>Células: <strong>Executado</strong> / <span style="color:#64748b;">P: Planejado · %</span> · Nº da tarefa (#) corresponde à justificativa abaixo da tabela</span>
          <span>Heating Cooling Tecnologia · Emitido em ${esc(nowFormatted)}</span>
        </footer>
      </article>
    `;
  }).join('') : `
    <article class="checkin-weekly-page">
      <div style="padding:48px 24px; text-align:center; color:#64748b;">
        <h2 style="margin:0 0 8px; color:#0f172a;">Nenhuma atividade encontrada na semana ${String(weekNum).padStart(2, '0')}</h2>
        <p style="margin:0;">Não há atividades planejadas ou executadas entre ${checkinFormatDate(weekStart)} e ${checkinFormatDate(weekEnd)} para os filtros atuais.</p>
      </div>
    </article>
  `;

  const weeklyEmbeddedCss = `
    <style id="checkinWeeklyPdfStyle">
      .checkin-weekly-deck {
        display: flex;
        flex-direction: column;
        gap: 20px;
      }
      .checkin-weekly-page {
        position: relative;
        overflow: hidden;
        background: #ffffff;
        color: #0f172a;
        border-radius: 10px;
        box-shadow: 0 8px 28px rgba(15, 23, 42, 0.12);
        padding: 24px 28px 20px 28px;
        font-family: 'Segoe UI', system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
        box-sizing: border-box;
      }
      .cw-wave-decor {
        position: absolute;
        left: 0;
        bottom: 0;
        width: 220px;
        height: 78px;
        pointer-events: none;
        z-index: 0;
      }
      .cw-head, .cw-table-wrap, .cw-deviations-box, .cw-footer {
        position: relative;
        z-index: 1;
      }
      .cw-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 18px;
        margin-bottom: 16px;
      }
      .cw-head-left {
        display: flex;
        align-items: center;
        gap: 16px;
        min-width: 0;
      }
      .cw-logo-box {
        flex: 0 0 auto;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .cw-logo-box img {
        height: 46px !important;
        width: auto !important;
        max-width: 135px !important;
        object-fit: contain;
        display: block;
      }
      .cw-title-block {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .cw-kicker {
        font-size: 9.5px;
        font-weight: 800;
        letter-spacing: 0.08em;
        color: #7c2130;
        text-transform: uppercase;
      }
      .cw-title-block h1 {
        margin: 0;
        font-size: 24px;
        line-height: 1.1;
        font-weight: 900;
        color: #0a2558;
        letter-spacing: -0.02em;
      }
      .cw-subtitle {
        font-size: 10.5px;
        color: #64748b;
        font-weight: 600;
      }
      .cw-kpi-cards {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 10px;
        flex: 0 0 auto;
      }
      .cw-kpi-card {
        min-width: 120px;
        padding: 8px 14px;
        border-radius: 10px;
        background: #f1f5f9;
        border: 1px solid #e2e8f0;
        text-align: center;
        display: flex;
        flex-direction: column;
        gap: 1px;
      }
      .cw-kpi-label {
        font-size: 10.5px;
        font-weight: 700;
        color: #334155;
      }
      .cw-kpi-value {
        font-size: 18px;
        line-height: 1.15;
        font-weight: 900;
        color: #0a2558;
      }
      .cw-kpi-sub {
        font-size: 9.5px;
        font-weight: 600;
        color: #64748b;
      }
      .cw-table-wrap {
        width: 100%;
      }
      .cw-table {
        width: 100%;
        border-collapse: collapse;
        table-layout: fixed;
        background: #ffffff;
        border: 1px solid #cbd5e1;
      }
      .cw-table thead th {
        background: #0a2558;
        color: #ffffff;
        font-size: 10.5px;
        font-weight: 800;
        padding: 8px 6px;
        border-right: 1px solid rgba(255, 255, 255, 0.16);
        text-align: center;
        white-space: nowrap;
      }
      .cw-table thead th:last-child { border-right: none; }
      .cw-table thead th.cw-th-idx { width: 3.1%; text-align: center; padding: 8px 3px; }
      .cw-table thead th.cw-th-disc { width: 9.2%; text-align: left; padding-left: 8px; }
      .cw-table thead th.cw-th-act { width: 24.4%; text-align: left; padding-left: 8px; }
      .cw-table thead th.cw-th-unit { width: 4.1%; text-align: center; padding: 8px 3px; }
      .cw-table thead th.cw-th-day { width: 7%; }
      .cw-table.has-sunday thead th.cw-th-act { width: 21.8%; }
      .cw-table.has-sunday thead th.cw-th-day { width: 6.3%; }
      .cw-table thead th.cw-th-day.is-anchor-col { background: #163b7a; box-shadow: inset 0 -2px 0 #38bdf8; }
      .cw-table thead th.cw-th-total { width: 10.7%; text-align: right; padding-right: 10px; }
      .cw-table thead th.cw-th-pct { width: 6.5%; text-align: center; padding: 8px 4px; }
      .cw-unit-col { text-align: center; padding: 5px 3px !important; white-space: nowrap; }
      .cw-unit-col span { display: inline-block; padding: 1px 5px; border-radius: 4px; background: #f1f5f9; border: 1px solid #e2e8f0; font-size: 9px; font-weight: 800; color: #0f172a; }
      .cw-pct-col { text-align: center; padding: 5px 4px !important; white-space: nowrap; }
      .cw-pct-badge {
        display: inline-block;
        padding: 2px 6px;
        border-radius: 999px;
        font-size: 9.5px;
        font-weight: 800;
        line-height: 1.2;
      }
      .cw-pct-badge.is-ok { background: #dcfce7; color: #15803d; }
      .cw-pct-badge.is-partial { background: #fef3c7; color: #b45309; }
      .cw-pct-badge.is-miss { background: #fee2e2; color: #b91c1c; }
      .cw-pct-badge.is-extra { background: #ede9fe; color: #6d28d9; }
      .cw-pct-badge.is-carry { background: #fef3c7; color: #b45309; }
      .cw-pct-badge.is-neutral { background: #f1f5f9; color: #64748b; }
      .cw-kpi-pct.is-ok { color: #15803d; }
      .cw-kpi-pct.is-partial { color: #b45309; }
      .cw-kpi-pct.is-miss { color: #b91c1c; }
      .cw-extra-tag {
        font-style: normal;
        font-weight: 800;
        color: #6d28d9;
      }
      .cw-dev-extra-tag {
        display: inline-block;
        padding: 0 4px;
        border-radius: 4px;
        background: #ede9fe;
        color: #6d28d9;
        font-size: 8.5px;
        font-weight: 800;
      }
      .cw-idx-col { text-align: center; padding: 5px 3px !important; }
      .cw-task-num {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 19px;
        height: 19px;
        padding: 0 4px;
        border-radius: 999px;
        background: #e2e8f0;
        color: #0a2558;
        font-size: 9.5px;
        font-weight: 800;
      }
      .cw-task-num.has-dev {
        background: #fee2e2;
        color: #b91c1c;
        border: 1px solid #fca5a5;
      }
      .cw-dev-days {
        display: flex;
        flex-direction: column;
        gap: 2px;
        margin-top: 3px;
      }
      .cw-dev-day-line {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px;
        font-size: 9.5px;
        line-height: 1.25;
      }
      .cw-dev-day-tag {
        font-weight: 800;
        color: #0a2558;
      }
      .cw-table tbody td {
        padding: 5.5px 6px;
        border-bottom: 1px solid #e2e8f0;
        border-right: 1px solid #eef2f6;
        font-size: 10.5px;
        vertical-align: middle;
        color: #1e293b;
      }
      .cw-table tbody td:last-child { border-right: none; }
      .cw-table tbody tr:nth-child(even) { background: #f8fafc; }
      .cw-table tbody tr.cw-disc-start td { border-top: 1.5px solid #cbd5e1; }
      .cw-disc-col { padding-left: 9px !important; color: #0a2558 !important; font-size: 11px !important; white-space: nowrap; }
      .cw-act-col { padding-left: 9px !important; line-height: 1.25; overflow-wrap: anywhere; }
      .cw-act-col strong { color: #0f172a; font-weight: 800; }
      .cw-act-col .cw-sep { color: #94a3b8; }
      .cw-act-col .cw-act-desc { color: #475569; font-weight: 500; }
      .cw-num { text-align: center; line-height: 1.15; }
      .cw-num.is-anchor-col { background: rgba(14, 165, 233, 0.05); }
      .cw-dash { color: #cbd5e1; font-weight: 600; }
      .cw-exec { display: block; font-size: 11px; font-weight: 800; color: #0f172a; }
      .cw-exec.is-ok { color: #15803d; }
      .cw-exec.is-partial { color: #b45309; }
      .cw-exec.is-miss { color: #b91c1c; }
      .cw-exec.is-extra { color: #1d4ed8; }
      .cw-exec.is-future { color: #94a3b8; font-weight: 600; }
      .cw-ref { font-size: 7.5px; font-weight: 900; color: #b91c1c; margin-left: 1px; }
      .cw-plan { display: block; font-size: 8.5px; font-weight: 600; color: #64748b; margin-top: 1px; white-space: nowrap; }
      .cw-plan.is-extra-label { color: #6d28d9; }
      .cw-plan.is-carry-label { color: #b45309; font-weight: 700; }
      .cw-total-col { text-align: right; padding-right: 10px !important; line-height: 1.2; white-space: nowrap; }
      .cw-total-exec { display: block; font-size: 11.5px; font-weight: 900; color: #0a2558; }
      .cw-deviations-box {
        margin-top: 12px;
        padding: 9px 12px;
        border-radius: 8px;
        background: #fffbeb;
        border: 1px solid #fde68a;
        border-left: 4px solid #d97706;
      }
      .cw-deviations-box.is-all-ok {
        background: #f0fdf4;
        border-color: #bbf7d0;
        border-left-color: #16a34a;
      }
      .cw-deviations-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
        margin-bottom: 7px;
      }
      .cw-deviations-head strong {
        font-size: 10.5px;
        font-weight: 800;
        color: #92400e;
        text-transform: uppercase;
        letter-spacing: 0.03em;
      }
      .cw-deviations-box.is-all-ok .cw-deviations-head strong { color: #15803d; }
      .cw-deviations-head span { font-size: 9px; font-weight: 600; color: #64748b; }
      .cw-dev-ok-msg { margin: 0; font-size: 10.5px; color: #166534; font-weight: 600; }
      .cw-deviations-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px 14px;
      }
      .cw-dev-item {
        display: flex;
        align-items: flex-start;
        gap: 7px;
        font-size: 10px;
        line-height: 1.28;
      }
      .cw-dev-badge {
        flex: 0 0 auto;
        width: 17px;
        height: 17px;
        border-radius: 999px;
        background: #b91c1c;
        color: #ffffff;
        font-size: 9px;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        margin-top: 1px;
      }
      .cw-dev-body { min-width: 0; flex: 1; }
      .cw-dev-title { color: #0f172a; font-weight: 600; }
      .cw-dev-act { color: #475569; font-weight: 500; }
      .cw-dev-qty {
        display: inline-block;
        margin-left: 4px;
        padding: 0 5px;
        border-radius: 4px;
        background: #fef3c7;
        color: #92400e;
        font-size: 9px;
        font-weight: 800;
      }
      .cw-dev-reason { color: #7f1d1d; font-weight: 700; margin-top: 1px; }
      .cw-dev-reason.is-empty { color: #94a3b8; font-weight: 500; font-style: italic; }
      .cw-footer {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        margin-top: 12px;
        padding-top: 7px;
        border-top: 1px solid #e2e8f0;
        font-size: 9px;
        color: #64748b;
        padding-left: 100px;
      }
      @media print {
        @page {
          size: A4 landscape;
          margin: 6mm;
        }
        .checkin-print-area .checkin-weekly-deck { gap: 0 !important; }
        .checkin-print-area .checkin-weekly-page {
          border-radius: 6px !important;
          border: 1px solid #cbd5e1 !important;
          box-shadow: none !important;
          padding: 3.5mm 4mm 3.5mm 4mm !important;
          margin: 0 0 4.5mm 0 !important;
          width: 100% !important;
          break-inside: auto !important;
          page-break-inside: auto !important;
        }
        .checkin-print-area .checkin-weekly-page:last-child {
          margin-bottom: 0 !important;
        }
        .checkin-print-area .checkin-weekly-page.is-compact-dh {
          break-inside: avoid !important;
          page-break-inside: avoid !important;
        }
        .checkin-print-area .cw-wave-decor { width: 120px !important; height: 42px !important; }
        .checkin-print-area .cw-pct-badge { padding: 1px 5px !important; font-size: 7pt !important; }
        .checkin-print-area .cw-head {
          margin-bottom: 8px !important;
          gap: 10px !important;
          break-inside: avoid !important;
          page-break-inside: avoid !important;
        }
        .checkin-print-area .cw-logo-box img { height: 34px !important; max-width: 110px !important; }
        .checkin-print-area .cw-kicker { font-size: 7pt !important; }
        .checkin-print-area .cw-title-block h1 { font-size: 16pt !important; }
        .checkin-print-area .cw-subtitle { font-size: 7pt !important; }
        .checkin-print-area .cw-kpi-card { min-width: 92px !important; padding: 4px 9px !important; }
        .checkin-print-area .cw-kpi-label { font-size: 7pt !important; }
        .checkin-print-area .cw-kpi-value { font-size: 12.5pt !important; }
        .checkin-print-area .cw-kpi-sub { font-size: 6.4pt !important; }
        .checkin-print-area .cw-table thead { display: table-header-group !important; }
        .checkin-print-area .cw-table tr { break-inside: avoid !important; page-break-inside: avoid !important; }
        .checkin-print-area .cw-table thead th { padding: 4.5px 4px !important; font-size: 7.4pt !important; }
        .checkin-print-area .cw-table tbody td { padding: 3.5px 4px !important; font-size: 7.4pt !important; }
        .checkin-print-area .cw-disc-col { font-size: 7.6pt !important; }
        .checkin-print-area .cw-exec { font-size: 7.8pt !important; }
        .checkin-print-area .cw-plan { font-size: 6.2pt !important; }
        .checkin-print-area .cw-total-exec { font-size: 8pt !important; }
        .checkin-print-area .cw-deviations-box {
          margin-top: 7px !important;
          padding: 6px 9px !important;
          break-inside: auto !important;
          page-break-inside: auto !important;
        }
        .checkin-print-area .cw-deviations-head { break-after: avoid !important; page-break-after: avoid !important; }
        .checkin-print-area .cw-deviations-head strong { font-size: 7.4pt !important; }
        .checkin-print-area .cw-dev-item {
          font-size: 7pt !important;
          break-inside: avoid !important;
          page-break-inside: avoid !important;
        }
        .checkin-print-area .cw-dev-badge { width: 13px !important; height: 13px !important; font-size: 6.6pt !important; }
        .checkin-print-area .cw-footer {
          margin-top: 7px !important;
          padding-top: 4px !important;
          padding-left: 78px !important;
          font-size: 6.4pt !important;
          break-inside: avoid !important;
          page-break-inside: avoid !important;
        }
      }
    </style>
  `;

  const content = `
    ${weeklyEmbeddedCss}
    <div class="no-print" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:16px; padding:10px 14px; background:#f8fafc; border:1.5px solid #cbd5e1; border-radius:8px;">
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
        <span style="font-size:12px; font-weight:800; color:#334155;">TIPO DO RELATÓRIO:</span>
        <button type="button" class="button compact button-outline" onclick="checkinOpenReportPDF('checkin')" style="font-size:11px; font-weight:800;">
          🟢 Check-in + Curva S (${checkinFormatDate(checkinSelectedDate)})
        </button>
        <button type="button" class="button compact button-dark" onclick="checkinOpenWeeklyCheckoutPDF()" style="font-size:11px; font-weight:800;">
          📊 Check-out (Acompanhamento Semanal)
        </button>
        <button type="button" class="button compact button-outline" onclick="checkinOpenReportPDF('checkout')" style="font-size:11px; font-weight:800;">
          📋 Detalhado Check-out + Curva S (${checkinFormatDate(checkinSelectedDate)})
        </button>
        <button type="button" class="button compact button-outline" onclick="checkinOpenReportPDF('curve')" style="font-size:11px; font-weight:800;">
          📈 Período da Curva S (${checkinFormatDate(checkinCurveStart)} a ${checkinFormatDate(checkinCurveEnd)})
        </button>
      </div>
      <div style="font-size:11px; color:#475569; font-weight:600;">
        📄 Arquivo: <strong style="color:#0f172a;">${esc(pdfFileName)}.pdf</strong>
      </div>
    </div>

    <div class="checkin-weekly-deck">
      ${dhPagesHtml}
    </div>
  `;

  modal(`
    <div style="padding:0;">
      <div class="modal-head no-print" style="padding:14px 20px; background:#0f172a; color:#ffffff; display:flex; justify-content:space-between; align-items:center;">
        <div>
          <h3 style="margin:0; font-size:15px; font-weight:900; color:#ffffff;">
            📊 Acompanhamento Check-out Semanal · ${esc(dhRefLabel)} · Semana ${String(weekNum).padStart(2, '0')}
          </h3>
          <p style="margin:2px 0 0; font-size:11px; color:#94a3b8;">
            Visão gerencial limpa com Planejado e Executado por dia da semana e motivos de desvio fora da tabela.
          </p>
        </div>
        <div style="display:flex; gap:8px;">
          <button type="button" class="button button-green" onclick="checkinPrintReportPDF('${esc(pdfFileName)}')" style="font-weight:800; font-size:12px; padding:8px 16px;">
            🖨️ Imprimir / Salvar em PDF
          </button>
          <button type="button" class="button button-outline" onclick="closeModal()" style="background:transparent; color:#ffffff; border-color:#475569; font-size:12px; padding:8px 14px;">
            ✕ Fechar
          </button>
        </div>
      </div>
      <div class="modal-body report-preview" style="padding:20px; background:#e2e8f0; max-height:calc(85vh - 70px); overflow:auto;">
        ${content}
      </div>
      <div class="modal-foot no-print" style="padding:12px 20px; background:#ffffff; border-top:1px solid #cbd5e1; display:flex; justify-content:space-between; align-items:center;">
        <span style="font-size:11px; color:#64748b; font-weight:600;">
          Dica: Na janela de impressão, selecione <strong>"Salvar como PDF"</strong> em orientação <strong>Paisagem (Landscape)</strong> e ative <strong>"Gráficos de segundo plano"</strong>.
        </span>
        <div style="display:flex; gap:8px;">
          <button type="button" class="button button-outline" onclick="closeModal()">Fechar</button>
          <button type="button" class="button button-green" onclick="checkinPrintReportPDF('${esc(pdfFileName)}')" style="font-weight:800;">
            🖨️ Imprimir / Salvar em PDF
          </button>
        </div>
      </div>
    </div>
  `, 'modal-paper');

  const backdrop = document.querySelector('.modal-backdrop');
  if (backdrop) {
    backdrop.classList.add('print-area', 'checkin-print-area');
  }
}

function checkinPrintReportPDF(filename = 'Relatorio-Checkin-Checkout') {
  const prevTitle = document.title;
  const prevScrollX = window.scrollX || 0;
  const prevScrollY = window.scrollY || 0;
  const previewEl = document.querySelector('.checkin-print-area .report-preview');
  const prevPreviewScrollTop = previewEl ? previewEl.scrollTop : 0;

  document.title = filename;
  if (previewEl) previewEl.scrollTop = 0;
  window.scrollTo(0, 0);

  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    document.title = prevTitle;
    if (previewEl) previewEl.scrollTop = prevPreviewScrollTop;
    window.scrollTo(prevScrollX, prevScrollY);
  };
  window.addEventListener('afterprint', restore, { once: true });
  setTimeout(restore, 15000);
  window.print();
}

window.renderCheckIn = renderCheckIn;
window.syncDailyWorkReportsFromSupabase = checkinSyncFromSupabase;
window.checkinSetTab = checkinSetTab;
window.checkinSetDay = checkinSetDay;
window.checkinSetDailyFilter = checkinSetDailyFilter;
window.checkinSaveDraft = checkinSaveDraft;
window.checkinRegister = checkinRegister;
window.checkinCopyWhatsApp = checkinCopyWhatsApp;
window.checkinCopyDayWhatsApp = checkinCopyDayWhatsApp;
window.checkinOpenImport = checkinOpenImport;
window.checkinDownloadTemplate = checkinDownloadTemplate;
window.checkinImportWeekly = checkinImportWeekly;
window.checkinOpenStandaloneExtra = checkinOpenStandaloneExtra;
window.checkinAddStandaloneExtra = checkinAddStandaloneExtra;
window.checkinOpenManualActivity = checkinOpenManualActivity;
window.checkinAddManualActivity = checkinAddManualActivity;
window.checkinDeleteActivity = checkinDeleteActivity;
window.checkinDeleteReport = checkinDeleteReport;
window.checkinSetPlanRange = checkinSetPlanRange;
window.checkinSetPlanEngineerFilter = checkinSetPlanEngineerFilter;
window.checkinSetPlanCompanyFilter = checkinSetPlanCompanyFilter;
window.checkinSetPlanDisciplineFilter = checkinSetPlanDisciplineFilter;
window.checkinSetPlanShiftFilter = checkinSetPlanShiftFilter;
window.checkinSetPlanSearch = checkinSetPlanSearch;
window.checkinOpenTaskEditor = checkinOpenTaskEditor;
window.checkinOnTaskEditorExecInput = checkinOnTaskEditorExecInput;
window.checkinOnTaskEditorStatusChange = checkinOnTaskEditorStatusChange;
window.checkinUpdateTaskEditorTotals = checkinUpdateTaskEditorTotals;
window.checkinSaveTaskEditor = checkinSaveTaskEditor;
window.checkinGetActivityDiscipline = checkinGetActivityDiscipline;
window.checkinGetActivityShift = checkinGetActivityShift;
window.checkinUpdateContractor = checkinUpdateContractor;
window.checkinUpdateCardTotals = checkinUpdateCardTotals;
window.checkinReportContractorsDisplay = checkinReportContractorsDisplay;
window.checkinLoadTestTasks = checkinLoadTestTasks;
window.checkinSetCurveRange = checkinSetCurveRange;
window.checkinSetCurveFilter = checkinSetCurveFilter;
window.checkinClearCurveAreaLocation = checkinClearCurveAreaLocation;
window.checkinUpdatePercent = checkinUpdatePercent;
window.checkinToggleOther = checkinToggleOther;
window.checkinToggleExtraReason = checkinToggleExtraReason;
window.checkinToggleExtraReasonOther = checkinToggleExtraReasonOther;
window.checkinAutoSaveReport = checkinAutoSaveReport;
window.checkinOnReportResponsibleChange = checkinOnReportResponsibleChange;
window.checkinOnPlannedChange = checkinOnPlannedChange;
window.checkinOnExecutedChange = checkinOnExecutedChange;
window.checkinOnTaskStatusChange = checkinOnTaskStatusChange;
window.checkinDismissCarryover = checkinDismissCarryover;
window.checkinCreateSubItems = checkinCreateSubItems;
window.checkinEditSubItems = checkinEditSubItems;
window.checkinToggleSubItem = checkinToggleSubItem;
window.checkinToggleSubItemsCollapse = checkinToggleSubItemsCollapse;
window.checkinJumpToDay = checkinJumpToDay;
window.checkinOnTaskDisciplineChange = checkinOnTaskDisciplineChange;
window.checkinOnTaskShiftChange = checkinOnTaskShiftChange;
window.checkinOnTaskExtraChange = checkinOnTaskExtraChange;
window.checkinUpdateTaskTime = checkinUpdateTaskTime;
window.checkinReopenTask = checkinReopenTask;
window.checkinOpenSummaryFromDaily = checkinOpenSummaryFromDaily;
window.checkinSetSummaryPeriod = checkinSetSummaryPeriod;
window.checkinSetSummaryRange = checkinSetSummaryRange;
window.checkinSetSummaryFilter = checkinSetSummaryFilter;
window.checkinOpenReportPDF = checkinOpenReportPDF;
window.checkinSetPdfDailyChartWindow = checkinSetPdfDailyChartWindow;
window.checkinTogglePdfHideSettledCarryover = checkinTogglePdfHideSettledCarryover;
window.checkinOpenWeeklyCheckoutPDF = checkinOpenWeeklyCheckoutPDF;
window.checkinPrintReportPDF = checkinPrintReportPDF;

/* ================= Barra de rolagem horizontal sincronizada no topo das tabelas ================= */
(function initCheckinHorizontalScrollbars() {
  let rafId = 0;
  const observedWraps = new WeakSet();
  const resizeObs = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => scheduleSync())
    : null;

  function syncAllBars() {
    rafId = 0;
    const wraps = document.querySelectorAll('.checkin-activity-table-wrap');
    wraps.forEach(wrap => {
      if (resizeObs && !observedWraps.has(wrap)) {
        observedWraps.add(wrap);
        resizeObs.observe(wrap);
        const tbl = wrap.querySelector('table');
        if (tbl) resizeObs.observe(tbl);
      }

      let bar = wrap.previousElementSibling;
      if (!bar || !bar.classList.contains('checkin-hscroll-bar')) {
        bar = document.createElement('div');
        bar.className = 'checkin-hscroll-bar';
        bar.innerHTML = '<button type="button" class="checkin-hscroll-btn" data-dir="-1" title="Rolar tabela para a esquerda">◀</button><div class="checkin-hscroll-track"><div class="checkin-hscroll-spacer"></div></div><button type="button" class="checkin-hscroll-btn" data-dir="1" title="Rolar tabela para a direita">▶</button>';
        wrap.parentNode?.insertBefore(bar, wrap);

        const track = bar.querySelector('.checkin-hscroll-track');
        let syncing = false;
        track.addEventListener('scroll', () => {
          if (syncing) return;
          syncing = true;
          wrap.scrollLeft = track.scrollLeft;
          syncing = false;
        }, { passive: true });
        wrap.addEventListener('scroll', () => {
          if (syncing) return;
          syncing = true;
          track.scrollLeft = wrap.scrollLeft;
          syncing = false;
        }, { passive: true });
        bar.querySelectorAll('.checkin-hscroll-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const dir = Number(btn.dataset.dir) || 1;
            wrap.scrollBy({ left: dir * 320, behavior: 'smooth' });
          });
        });
      }

      const track = bar.querySelector('.checkin-hscroll-track');
      const spacer = bar.querySelector('.checkin-hscroll-spacer');
      const needsScroll = wrap.scrollWidth > wrap.clientWidth + 2;
      bar.hidden = !needsScroll;
      if (needsScroll && spacer && track) {
        spacer.style.width = `${wrap.scrollWidth}px`;
        track.scrollLeft = wrap.scrollLeft;
      }
    });
  }

  function scheduleSync() {
    if (rafId) return;
    rafId = requestAnimationFrame(syncAllBars);
  }

  window.addEventListener('resize', scheduleSync, { passive: true });
  const startObserver = () => {
    const appEl = document.getElementById('app') || document.body;
    if (!appEl) return;
    const obs = new MutationObserver(scheduleSync);
    obs.observe(appEl, { childList: true, subtree: true });
    scheduleSync();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver);
  } else {
    startObserver();
  }
})();
