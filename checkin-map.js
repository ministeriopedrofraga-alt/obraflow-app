/* ==========================================================================
   Mapa Iluminado de Check-in / Check-out — Planta Geral (DH 01 a DH 10)
   Térreo (0160-1.00) + Cobertura (0160-3.00) extraídos dos DWGs executivos
   ========================================================================== */

const checkinMapState = {
  floor: 'terreo', // 'terreo' | 'cobertura'
  theme: localStorage.getItem('obraflow_checkin_map_theme_v2') || 'light', // 'light' | 'dark'
  statusFilter: '', // '' | 'running' | 'complete' | 'partial' | 'suspended' | 'planned'
  search: '',
  selectedZoneId: '',
  focusDh: '',
  showAllLabels: true,
  data: { terreo: null, cobertura: null },
  loading: { terreo: false, cobertura: false },
  error: { terreo: '', cobertura: '' },
  vb: null, // { x, y, w, h }
  dragging: false,
  dragStart: null,
  dragMoved: false
};

const CHECKIN_MAP_STATUS_META = {
  running: {
    key: 'running',
    label: 'Em andamento (Check-in)',
    short: 'Em campo',
    color: '#0284c7',
    glow: 'rgba(2, 132, 199, 0.50)',
    fillLight: 'rgba(14, 165, 233, 0.42)',
    fillDark: 'rgba(14, 165, 233, 0.48)',
    stroke: '#0369a1',
    strokeDark: '#38bdf8',
    priority: 5
  },
  suspended: {
    key: 'suspended',
    label: 'Suspenso / Desvio',
    short: 'Desvio',
    color: '#dc2626',
    glow: 'rgba(220, 38, 38, 0.48)',
    fillLight: 'rgba(239, 68, 68, 0.38)',
    fillDark: 'rgba(239, 68, 68, 0.45)',
    stroke: '#b91c1c',
    strokeDark: '#f87171',
    priority: 4
  },
  partial: {
    key: 'partial',
    label: 'Parcial',
    short: 'Parcial',
    color: '#d97706',
    glow: 'rgba(217, 119, 6, 0.45)',
    fillLight: 'rgba(245, 158, 11, 0.38)',
    fillDark: 'rgba(245, 158, 11, 0.44)',
    stroke: '#b45309',
    strokeDark: '#fbbf24',
    priority: 3
  },
  complete: {
    key: 'complete',
    label: 'Concluído (Check-out)',
    short: 'Concluído',
    color: '#16a34a',
    glow: 'rgba(22, 163, 74, 0.45)',
    fillLight: 'rgba(34, 197, 94, 0.38)',
    fillDark: 'rgba(34, 197, 94, 0.44)',
    stroke: '#15803d',
    strokeDark: '#4ade80',
    priority: 2
  },
  planned: {
    key: 'planned',
    label: 'Planejado (sem check-in)',
    short: 'Planejado',
    color: '#6366f1',
    glow: 'rgba(99, 102, 241, 0.32)',
    fillLight: 'rgba(99, 102, 241, 0.18)',
    fillDark: 'rgba(129, 140, 248, 0.24)',
    stroke: '#4f46e5',
    strokeDark: '#a5b4fc',
    priority: 1
  }
};

function checkinMapNormalizeText(value) {
  return String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[^A-Z0-9.\s/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function checkinMapEnsureData(floor = checkinMapState.floor) {
  const key = floor === 'cobertura' ? 'cobertura' : 'terreo';
  if (checkinMapState.data[key]) return checkinMapState.data[key];
  if (checkinMapState.loading[key]) return null;
  checkinMapState.loading[key] = true;
  checkinMapState.error[key] = '';
  try {
    const url = key === 'cobertura'
      ? './assets/plantas/mapa-cobertura.json?v=20261222_v281'
      : './assets/plantas/mapa-terreo.json?v=20261222_v281';
    const resp = await fetch(url, { cache: 'no-cache' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    checkinMapState.data[key] = json;
    return json;
  } catch (err) {
    console.warn('Erro ao carregar planta do mapa:', err);
    checkinMapState.error[key] = 'Não foi possível carregar o arquivo da planta.';
    return null;
  } finally {
    checkinMapState.loading[key] = false;
  }
}

async function checkinMapEnsureBothFloors() {
  await Promise.all([checkinMapEnsureData('terreo'), checkinMapEnsureData('cobertura')]);
}

function checkinMapActivityStatusKey(report, activity) {
  const activities = Array.isArray(report?.activities) ? report.activities : [];
  const hasAnyTaskTime = activities.some(a => a?.checkinAt || a?.checkoutAt);
  const effCheckinAt = activity?.checkinAt || (!hasAnyTaskTime ? report?.checkinAt : '') || '';
  const effCheckoutAt = activity?.checkoutAt || (!hasAnyTaskTime ? report?.checkoutAt : '') || '';

  const st = typeof checkinResolveMigratedStatus === 'function'
    ? checkinResolveMigratedStatus(activity, effCheckinAt, effCheckoutAt)
    : String(activity?.status || 'Não iniciado');

  if (st === 'Suspenso') return 'suspended';
  if (st === 'Concluído') return 'complete';
  if (st === 'Parcial') return 'partial';
  if (st === 'Iniciado' || Boolean(effCheckinAt)) return 'running';
  return 'planned';
}

function checkinMapDetectFloor(report, activity) {
  const locOnly = checkinMapNormalizeText([
    activity?.location,
    activity?.subArea,
    activity?.sectorName
  ].filter(Boolean).join(' '));

  // Se o local menciona explicitamente Cobertura/CAG/Chiller/Dog House/Panel Room/Anel -> cobertura
  if (/\b(?:COBERTURA|ROOFTOP|ROOF|CAG|CHILLER|CHILLERS|ANEL\s+PRINCIPAL|ANEL\s+SUPERCORE|DOG\s*HOUSE|DOGHOUSE|PANEL\s*ROOM|SHAFTS?\s+NORTE|SHAFTS?\s+SUL|BY\s*PASS|BYPASS)\b/.test(locOnly)) {
    return 'cobertura';
  }
  // Se o local menciona explicitamente ambientes do Térreo -> terreo (não deixa texto da atividade puxar para cobertura)
  if (/\b(?:TERREO|DATA\s*HALL|FAN\s*WALLS?[AB]?|FW(?:0?\d{1,2})?[AB]?|PDU|SUB\s*\d|SUB\s*Z|SALAS?\s+ELETRICAS?|RMU|TRAFO|GERADOR|GEN\.?|DAY\s*TANK|MVSG|SWG|RISER|SCNR|NOC|SOC|LOBBY|STAGING|DOCK)\b/.test(locOnly)) {
    return 'terreo';
  }

  const stageText = checkinMapNormalizeText(report?.stage || '');
  if (/\b(?:COBERTURA|ROOFTOP|CAG|CHILLER|ANEL)\b/.test(stageText)) {
    return 'cobertura';
  }
  return 'terreo';
}

function checkinMapNormalizeDh(raw) {
  if (typeof checkinNormalizeDataHall === 'function') {
    const res = checkinNormalizeDataHall(raw);
    if (res) return res;
  }
  const m = String(raw || '').match(/\b(?:DH|CAG|DATA\s*HALL)\s*0?(\d{1,2})\b/i);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 10) return `DH ${String(n).padStart(2, '0')}`;
  }
  return '';
}

function checkinMapDetectFanWallSides(locNorm) {
  const hasA = /\b(?:FAN\s*WALLS?|FW)\s*(?:0?\d{1,2})?\s*(?:[-/]\s*)?(?:LADO\s+)?A\b/.test(locNorm)
    || /\b(?:FAN\s*WALLS?|FW)(?:0?\d{1,2})?A\b/.test(locNorm)
    || /\b(?:CORREDOR|LADO)\s+A\b/.test(locNorm)
    || /\bA\s*[/&]\s*B\b/.test(locNorm)
    || /\bA\s+E\s+B\b/.test(locNorm);

  const hasB = /\b(?:FAN\s*WALLS?|FW)\s*(?:0?\d{1,2})?\s*(?:[-/]\s*)?(?:LADO\s+)?B\b/.test(locNorm)
    || /\b(?:FAN\s*WALLS?|FW)(?:0?\d{1,2})?B\b/.test(locNorm)
    || /\b(?:CORREDOR|LADO)\s+B\b/.test(locNorm)
    || /\bA\s*[/&]\s*B\b/.test(locNorm)
    || /\bA\s+E\s+B\b/.test(locNorm);

  return { hasA, hasB };
}

function checkinMapMatchZonesForActivity(report, activity, floorData) {
  if (!floorData || !Array.isArray(floorData.zones)) return [];
  const dh = checkinMapNormalizeDh(report?.dh)
    || checkinMapNormalizeDh(activity?.location)
    || '';
  const dhNum = dh ? Number(dh.replace(/\D+/g, '')) : 0;

  const locNorm = checkinMapNormalizeText([
    activity?.location,
    activity?.subArea,
    activity?.sectorName
  ].filter(Boolean).join(' '));
  const fullNorm = checkinMapNormalizeText([locNorm, activity?.activity].filter(Boolean).join(' '));

  const zones = floorData.zones;
  const dhZones = dh ? zones.filter(z => z.dh === dh) : zones;
  const matched = [];
  const addMatch = (z) => {
    if (z && !matched.some(m => m.id === z.id)) matched.push(z);
  };

  if (floorData.floor === 'terreo') {
    // 1. Códigos explícitos de sala: X.Y (ex: 4.1, 4.2) e Z.1 / Z.2 / Z1 / Z2
    const codes = [];
    const xyMatches = locNorm.matchAll(/\b(\d{1,2})\.(\d)\b/g);
    for (const m of xyMatches) codes.push(`${Number(m[1])}.${m[2]}`);
    if (/\bZ\.?1\b/.test(locNorm)) codes.push('Z.1');
    if (/\bZ\.?2\b/.test(locNorm)) codes.push('Z.2');

    const wantsRmu = /\b(?:RMU|TRAFO)\b/.test(locNorm);
    const wantsGen = /\b(?:GEN|GERADOR)\b/.test(locNorm) && !wantsRmu;
    const wantsShaft = /\bSHAFT\b/.test(locNorm);
    const wantsDayTank = /\bDAY\s*TANK\b/.test(locNorm);
    const wantsIdf = /\bIDF\b/.test(locNorm);
    const wantsSub = /\b(?:SUB|ELETRICA|ELETRICAS|SE)\b/.test(locNorm) || (!wantsRmu && !wantsGen && !wantsShaft && !wantsDayTank && !wantsIdf);

    if (codes.length) {
      for (const code of codes) {
        const pool = zones.filter(z => !dh || z.dh === dh || /^Z\./.test(code));
        if (wantsRmu) addMatch(pool.find(z => z.kind === 'rmu' && checkinMapNormalizeText(z.shortLabel) === `RMU ${code}`));
        if (wantsGen) addMatch(pool.find(z => z.kind === 'gerador' && checkinMapNormalizeText(z.shortLabel) === `GEN ${code}`));
        if (wantsShaft) addMatch(pool.find(z => z.kind === 'shaft' && checkinMapNormalizeText(z.shortLabel) === `SH ${code}`));
        if (wantsDayTank) addMatch(pool.find(z => z.kind === 'gerador' && checkinMapNormalizeText(z.shortLabel) === `DT ${code}`));
        if (wantsIdf) addMatch(pool.find(z => z.kind === 'apoio' && checkinMapNormalizeText(z.label).includes(`IDF ${code}`)));
        if (wantsSub) addMatch(pool.find(z => z.kind === 'eletrica' && checkinMapNormalizeText(z.shortLabel) === `SUB ${code}`));
      }
      if (matched.length) return matched;
    }

    // 2. Fan Wall A / B (aceita FWA, FWB, FW 04B, FANWALLA, FANWALL B, CORREDOR FWB, etc.)
    if (/\b(?:FAN\s*WALLS?[AB]?|FW(?:0?\d{1,2})?[AB]?)\b/.test(locNorm)) {
      const explicitDhMatch = locNorm.match(/\b(?:FAN\s*WALLS?|FW)\s*0?(\d{1,2})\s*[AB]?\b/);
      const targetDh = explicitDhMatch ? `DH ${String(Number(explicitDhMatch[1])).padStart(2, '0')}` : dh;
      const pool = targetDh ? zones.filter(z => z.dh === targetDh && z.kind === 'fanwall') : dhZones.filter(z => z.kind === 'fanwall');
      const { hasA, hasB } = checkinMapDetectFanWallSides(locNorm);
      if (hasA && !hasB) {
        addMatch(pool.find(z => z.id.endsWith('-a')));
        if (matched.length) return matched;
      }
      if (hasB && !hasA) {
        addMatch(pool.find(z => z.id.endsWith('-b')));
        if (matched.length) return matched;
      }
      if (pool.length) {
        pool.forEach(addMatch);
        return matched;
      }
    }

    // 3. PDU
    if (/\bPDU\b/.test(locNorm)) {
      const pdu = dhZones.find(z => z.kind === 'pdu');
      if (pdu) { addMatch(pdu); return matched; }
    }

    // 4. SUPERCORE / SCNR
    if (/\b(?:SUPERCORE|SUPER\s*CORE|SCNR)\b/.test(locNorm)) {
      const scnr = dhZones.find(z => z.kind === 'supercore');
      const grp = dhZones.find(z => z.kind === 'group-supercore');
      if (/\bSCNR\b/.test(locNorm) && scnr) { addMatch(scnr); return matched; }
      if (grp) { addMatch(grp); return matched; }
    }

    // 5. Salas Elétricas (geral)
    if (/\b(?:SALAS?\s+ELETRICAS?|ELETRICAS?|SUBESTACAO)\b/.test(locNorm)) {
      const grp = dhZones.find(z => z.kind === 'group-eletrica');
      if (grp) { addMatch(grp); return matched; }
    }

    // 6. Corredor Gerador / Salas RMUs (geral)
    if (/\b(?:GERADOR|GERADORES|RMU|RMUS|TRAFO|CORREDOR\s+GER)\b/.test(locNorm)) {
      const grp = dhZones.find(z => z.kind === 'group-gerador');
      if (grp) { addMatch(grp); return matched; }
    }

    // 7. Salas de apoio / centro
    for (const token of ['MVSG', 'RISER', 'SWG', 'NOC', 'SOC', 'LOBBY', 'STAGING', 'DOCK', 'MMR', 'MDF', 'STORAGE', 'IDF']) {
      if (new RegExp(`\\b${token}\\b`).test(locNorm)) {
        const hit = dhZones.find(z => checkinMapNormalizeText(z.label).includes(token))
          || zones.find(z => checkinMapNormalizeText(z.label).includes(token));
        if (hit) { addMatch(hit); return matched; }
      }
    }

    // 8. Data Hall explícito ou fallback do DH
    const dhZone = dhZones.find(z => z.kind === 'datahall');
    if (dhZone) { addMatch(dhZone); return matched; }
  } else {
    // COBERTURA
    const dhHouseMatch = locNorm.match(/\bDOG\s*HOUSE\s*0?(\d{1,2})([A-F](?:-0?\d{1,2}[A-F])?)\b/);
    if (dhHouseMatch) {
      const code = `${String(Number(dhHouseMatch[1])).padStart(2, '0')}${dhHouseMatch[2]}`;
      const hit = zones.find(z => z.kind === 'doghouse' && checkinMapNormalizeText(z.label).includes(code));
      if (hit) { addMatch(hit); return matched; }
    }

    if (/\b(?:PANEL\s*ROOM|SALA\s+DE?\s*PAINEIS)\b/.test(locNorm)) {
      const hit = dhZones.find(z => z.kind === 'panelroom');
      if (hit) { addMatch(hit); return matched; }
    }
    if (/\bIDF\b/.test(locNorm)) {
      const hit = dhZones.find(z => z.kind === 'apoio' && /IDF/i.test(z.label));
      if (hit) { addMatch(hit); return matched; }
    }

    if (/\b(?:ANEL\s+PRINCIPAL|ANEL|BY\s*PASS|BYPASS|BARRAMENTO)\b/.test(fullNorm) && !/\bANEL\s+SUPERCORE\b/.test(fullNorm)) {
      const hit = dhZones.find(z => z.kind === 'anel');
      if (hit) { addMatch(hit); return matched; }
    }

    if (/\b(?:ANEL\s+SUPERCORE|SUPERCORE|SUPER\s*CORE)\b/.test(fullNorm)) {
      const hit = dhZones.find(z => z.kind === 'supercore-roof');
      if (hit) { addMatch(hit); return matched; }
    }

    if (/\b(?:CAG\s+NORTE|CAG\s+SUL|SHAFTS?\s+NORTE|SHAFTS?\s+SUL|DOG\s*HOUSES?)\b/.test(fullNorm)) {
      const hit = dhZones.find(z => z.kind === 'shaft-roof');
      if (hit) { addMatch(hit); return matched; }
    }

    const cagZone = dhZones.find(z => z.kind === 'cag');
    if (cagZone) { addMatch(cagZone); return matched; }

    if (dhNum >= 1 && dhNum <= 10) {
      const byNum = zones.find(z => z.dh === `DH ${String(dhNum).padStart(2, '0')}` && z.kind === 'cag');
      if (byNum) { addMatch(byNum); return matched; }
    }
  }

  return matched;
}

function checkinMapCollectFilteredEntries() {
  const { visibleReports } = checkinComputeDailyView();
  const searchNorm = checkinMapNormalizeText(checkinMapState.search);
  const entries = [];

  for (const report of visibleReports) {
    for (const activity of (report.activities || [])) {
      const statusKey = checkinMapActivityStatusKey(report, activity);
      if (checkinMapState.statusFilter && statusKey !== checkinMapState.statusFilter) continue;
      if (searchNorm) {
        const hay = checkinMapNormalizeText([
          report.dh, report.engineer, report.contractor,
          activity.location, activity.activity, activity.discipline,
          activity.contractor, activity.subArea, activity.sectorName
        ].filter(Boolean).join(' '));
        if (!hay.includes(searchNorm)) continue;
      }
      const floor = checkinMapDetectFloor(report, activity);
      const discipline = typeof checkinGetActivityDiscipline === 'function'
        ? checkinGetActivityDiscipline(report, activity)
        : (activity.discipline || report.discipline || '');
      const shift = typeof checkinGetActivityShift === 'function'
        ? checkinGetActivityShift(report, activity)
        : (activity.shift || report.shift || 'Diurno');
      const contractor = String(activity.contractor || report.contractor || '').trim();
      const planned = typeof checkinParseNumber === 'function' ? checkinParseNumber(activity.plannedMeters) : Number(activity.plannedMeters || 0);
      const executed = typeof checkinParseNumber === 'function' ? checkinParseNumber(activity.executedMeters) : Number(activity.executedMeters || 0);
      const crew = Number(activity.actualCrew || 0);

      entries.push({
        report,
        activity,
        floor,
        statusKey,
        discipline,
        shift,
        contractor,
        planned,
        executed,
        crew,
        hasProblem: Boolean(activity.problemCode || statusKey === 'suspended')
      });
    }
  }
  return entries;
}

function checkinMapBuildZoneIndex(entries, floorData) {
  const byZone = new Map();
  const unmapped = [];
  if (!floorData) return { byZone, unmapped };

  for (const entry of entries) {
    if (entry.floor !== floorData.floor) continue;
    const matchedZones = checkinMapMatchZonesForActivity(entry.report, entry.activity, floorData);
    if (!matchedZones.length) {
      unmapped.push(entry);
      continue;
    }
    for (const zone of matchedZones) {
      let bucket = byZone.get(zone.id);
      if (!bucket) {
        bucket = {
          zone,
          entries: [],
          statusKey: 'planned',
          priority: 0,
          hasProblem: false,
          totalCrew: 0,
          totalPlanned: 0,
          totalExecuted: 0,
          disciplines: new Set()
        };
        byZone.set(zone.id, bucket);
      }
      bucket.entries.push(entry);
      const meta = CHECKIN_MAP_STATUS_META[entry.statusKey] || CHECKIN_MAP_STATUS_META.planned;
      if (meta.priority > bucket.priority) {
        bucket.priority = meta.priority;
        bucket.statusKey = entry.statusKey;
      }
      if (entry.hasProblem) bucket.hasProblem = true;
      bucket.totalCrew += entry.crew;
      bucket.totalPlanned += entry.planned;
      bucket.totalExecuted += entry.executed;
      if (entry.discipline) bucket.disciplines.add(entry.discipline);
    }
  }
  return { byZone, unmapped };
}

function checkinMapDefaultViewBox(floorData) {
  const [x, y, w, h] = floorData?.viewBox || [0, 0, 1200, 400];
  return { x, y, w, h };
}

function checkinMapTargetViewBox(floorData, focusDh) {
  const def = checkinMapDefaultViewBox(floorData);
  if (focusDh && floorData?.dhs?.[focusDh]) {
    const b = floorData.dhs[focusDh];
    const padX = Math.max(16, b.w * 0.10);
    const padY = Math.max(10, b.h * 0.10);
    return {
      x: Math.max(def.x, b.x - padX),
      y: Math.max(def.y, b.y - padY),
      w: Math.min(def.w, b.w + padX * 2),
      h: Math.min(def.h, b.h + padY * 2)
    };
  }
  return def;
}

function checkinRenderMap(engineers, dataHalls, areas, disciplines, companies) {
  // Garante que uma re-renderização nunca deixe o mapa travado em modo de arraste
  checkinMapState.dragging = false;
  checkinMapState.dragStart = null;
  checkinMapState.dragMoved = false;

  const terreoData = checkinMapState.data.terreo;
  const cobData = checkinMapState.data.cobertura;
  const activeFloor = checkinMapState.floor;
  const floorData = activeFloor === 'cobertura' ? cobData : terreoData;

  if (!terreoData || !cobData) {
    checkinMapEnsureBothFloors().then(() => {
      if (checkinActiveTab === 'mapa') renderCheckIn();
    });
  }

  if (checkinDhFilter && checkinMapState.focusDh !== checkinDhFilter) {
    checkinMapState.focusDh = checkinDhFilter;
    if (floorData) checkinMapState.vb = checkinMapTargetViewBox(floorData, checkinDhFilter);
  }

  const allEntries = checkinMapCollectFilteredEntries();
  const terreoCount = allEntries.filter(e => e.floor === 'terreo').length;
  const cobCount = allEntries.filter(e => e.floor === 'cobertura').length;
  const otherFloorCount = activeFloor === 'cobertura' ? terreoCount : cobCount;

  const dhStats = new Map();
  for (const dh of dataHalls) dhStats.set(dh, { total: 0, running: 0, complete: 0, suspended: 0 });
  for (const e of allEntries) {
    const dh = checkinMapNormalizeDh(e.report.dh);
    if (!dh || !dhStats.has(dh)) continue;
    const s = dhStats.get(dh);
    s.total++;
    if (e.statusKey === 'running') s.running++;
    if (e.statusKey === 'complete') s.complete++;
    if (e.statusKey === 'suspended') s.suspended++;
  }

  const { byZone, unmapped } = checkinMapBuildZoneIndex(allEntries, floorData);
  const activeBuckets = [...byZone.values()].sort((a, b) => b.priority - a.priority || b.entries.length - a.entries.length);

  if (checkinMapState.selectedZoneId && !byZone.has(checkinMapState.selectedZoneId)) {
    const existsOnFloor = floorData?.zones?.some(z => z.id === checkinMapState.selectedZoneId);
    if (!existsOnFloor) checkinMapState.selectedZoneId = '';
  }

  if (floorData && !checkinMapState.vb) {
    checkinMapState.vb = checkinMapTargetViewBox(floorData, checkinMapState.focusDh);
  }

  const isDark = checkinMapState.theme === 'dark';
  const runningTotal = allEntries.filter(e => e.statusKey === 'running').length;
  const completeTotal = allEntries.filter(e => e.statusKey === 'complete').length;
  const partialTotal = allEntries.filter(e => e.statusKey === 'partial').length;
  const suspendedTotal = allEntries.filter(e => e.statusKey === 'suspended').length;
  const plannedTotal = allEntries.filter(e => e.statusKey === 'planned').length;
  const totalCrew = allEntries.reduce((s, e) => s + e.crew, 0);

  return `
    <section class="checkin-filter-panel checkin-map-filters">
      <label><span>Data</span><input type="date" data-checkin-daily-date value="${checkinSelectedDate}" oninput="checkinMapSetDay(this.value)" onchange="checkinMapSetDay(this.value)"></label>
      <label><span>Turno</span><select onchange="checkinMapSetFilter('shift', this.value)">${checkinShiftSelectOptions(checkinShiftFilter, 'Todos')}</select></label>
      <label><span>Disciplina</span><select onchange="checkinMapSetFilter('discipline', this.value)">${checkinSelectOptions(disciplines, checkinDisciplineFilter, 'Todas')}</select></label>
      <label><span>Empresa</span><select onchange="checkinMapSetFilter('company', this.value)">${checkinSelectOptions(companies, checkinCompanyFilter, 'Todas')}</select></label>
      <label><span>Engenheiro</span><select onchange="checkinMapSetFilter('engineer', this.value)">${checkinSelectOptions(engineers, checkinEngineerFilter, 'Todos')}</select></label>
      <label><span>Status no mapa</span>
        <select onchange="checkinMapSetStatusFilter(this.value)">
          <option value="" ${!checkinMapState.statusFilter ? 'selected' : ''}>Todos os status</option>
          <option value="running" ${checkinMapState.statusFilter === 'running' ? 'selected' : ''}>🔵 Em andamento (${runningTotal})</option>
          <option value="complete" ${checkinMapState.statusFilter === 'complete' ? 'selected' : ''}>🟢 Concluído (${completeTotal})</option>
          <option value="partial" ${checkinMapState.statusFilter === 'partial' ? 'selected' : ''}>🟡 Parcial (${partialTotal})</option>
          <option value="suspended" ${checkinMapState.statusFilter === 'suspended' ? 'selected' : ''}>🔴 Suspenso / Desvio (${suspendedTotal})</option>
          <option value="planned" ${checkinMapState.statusFilter === 'planned' ? 'selected' : ''}>🟣 Planejado (${plannedTotal})</option>
        </select>
      </label>
      <label><span>Buscar sala / serviço</span><input type="search" value="${esc(checkinMapState.search)}" placeholder="Ex.: 4.1, Z2, RMU, Fan Wall..." oninput="checkinMapSetSearch(this.value)"></label>
      <button class="button button-outline" onclick="checkinLoadReports({force:true}).then(renderCheckIn)">${icon('refresh')} Atualizar</button>
    </section>

    <section class="checkin-map-topbar">
      <div class="checkin-map-floor-switch" role="tablist" aria-label="Pavimento do mapa">
        <button class="${activeFloor === 'terreo' ? 'active' : ''}" onclick="checkinMapSetFloor('terreo')">
          🏢 Térreo <span class="cm-count">${terreoCount}</span>
        </button>
        <button class="${activeFloor === 'cobertura' ? 'active' : ''}" onclick="checkinMapSetFloor('cobertura')">
          ❄️ Cobertura <span class="cm-count">${cobCount}</span>
        </button>
      </div>

      <div class="checkin-map-kpis">
        <span class="cm-kpi running"><i></i> <strong>${runningTotal}</strong> em campo</span>
        <span class="cm-kpi complete"><i></i> <strong>${completeTotal}</strong> concluídas</span>
        <span class="cm-kpi partial"><i></i> <strong>${partialTotal}</strong> parciais</span>
        ${suspendedTotal ? `<span class="cm-kpi suspended"><i></i> <strong>${suspendedTotal}</strong> desvios</span>` : ''}
        <span class="cm-kpi planned"><i></i> <strong>${plannedTotal}</strong> planejadas</span>
        <span class="cm-kpi crew">👷 <strong>${totalCrew}</strong> pessoas</span>
      </div>

      <div class="checkin-map-view-actions">
        <button class="button button-dark compact" onclick="checkinMapExportPdf()" title="Exportar planta iluminada em PDF">📄 PDF Iluminado</button>
        <button class="button button-outline compact" onclick="checkinMapToggleLabels()" title="Mostrar/ocultar nomes das salas">${checkinMapState.showAllLabels ? '🏷️ Ocultar nomes' : '🏷️ Mostrar nomes'}</button>
        <button class="button button-outline compact" onclick="checkinMapToggleTheme()" title="Alternar tema claro/escuro">${isDark ? '☀️ Planta clara' : '🌙 Planta escura'}</button>
      </div>
    </section>

    <section class="checkin-map-dh-strip" aria-label="Atalho por Data Hall">
      <button class="cm-dh-pill ${!checkinMapState.focusDh ? 'active' : ''}" onclick="checkinMapFocusDh('')">
        🌐 Site Geral <small>(${allEntries.length})</small>
      </button>
      ${dataHalls.map(dh => {
    const st = dhStats.get(dh) || { total: 0, running: 0, suspended: 0 };
    const dotClass = st.running ? 'is-running' : st.suspended ? 'is-suspended' : st.total ? 'is-active' : '';
    return `<button class="cm-dh-pill ${checkinMapState.focusDh === dh ? 'active' : ''} ${st.total ? 'has-work' : ''}" onclick="checkinMapFocusDh('${esc(dh)}')">
          ${dotClass ? `<span class="cm-dh-dot ${dotClass}"></span>` : ''}${esc(dh)} ${st.total ? `<small>(${st.total})</small>` : ''}
        </button>`;
  }).join('')}
    </section>

    <section class="checkin-map-workspace">
      <div class="checkin-map-canvas-card ${isDark ? 'theme-dark' : 'theme-light'}">
        <div class="checkin-map-canvas-head">
          <div>
            <strong>${esc(floorData?.title || (activeFloor === 'cobertura' ? 'Cobertura' : 'Pavimento Térreo'))}</strong>
            <small>${checkinFormatDate(checkinSelectedDate)} · ${checkinMapState.focusDh || 'Todos os DHs (DH 01 a DH 10)'} · ${activeBuckets.length} local(is) iluminado(s)</small>
          </div>
          <div class="checkin-map-zoom-controls">
            <button type="button" onclick="checkinMapZoom(0.75)" title="Aproximar">+</button>
            <button type="button" onclick="checkinMapZoom(1.33)" title="Afastar">−</button>
            <button type="button" onclick="checkinMapResetZoom()" title="Enquadrar planta inteira">⟲</button>
          </div>
        </div>

        <div class="checkin-map-stage" id="checkinMapStage"
          onwheel="checkinMapOnWheel(event)"
          onpointerdown="checkinMapOnPointerDown(event)"
          onpointermove="checkinMapOnPointerMove(event)"
          onpointerup="checkinMapOnPointerUp(event)"
          onpointerleave="checkinMapOnPointerUp(event)"
          onpointercancel="checkinMapOnPointerUp(event)">
          ${floorData
      ? checkinMapBuildSvg(floorData, byZone, isDark)
      : `<div class="checkin-map-loading">${checkinMapState.error[activeFloor] || 'Carregando planta arquitetônica…'}</div>`}
          <div id="checkinMapTooltip" class="checkin-map-tooltip" style="display:none"></div>
        </div>

        <div class="checkin-map-legend">
          <span><i style="background:#0284c7;box-shadow:0 0 8px #0284c7"></i> Em andamento (Check-in)</span>
          <span><i style="background:#16a34a"></i> Concluído (Check-out)</span>
          <span><i style="background:#d97706"></i> Parcial</span>
          <span><i style="background:#dc2626"></i> Suspenso / Desvio</span>
          <span><i style="background:#6366f1"></i> Planejado</span>
          <span class="cm-legend-tip">Scroll para zoom · Arraste para mover · Clique em um local para ver as atividades</span>
        </div>
      </div>

      <aside class="checkin-map-sidebar">
        ${checkinMapRenderSidebar(floorData, byZone, activeBuckets, unmapped, otherFloorCount)}
      </aside>
    </section>
  `;
}

function checkinMapArchitecturalBaseFill(kind, isDark) {
  if (isDark) {
    if (kind === 'datahall' || kind === 'cag') return 'rgba(30, 58, 95, 0.42)';
    if (kind === 'fanwall' || kind === 'anel') return 'rgba(51, 65, 85, 0.42)';
    if (kind === 'pdu' || kind === 'supercore' || kind === 'group-supercore' || kind === 'supercore-roof') return 'rgba(30, 41, 59, 0.45)';
    if (kind === 'eletrica' || kind === 'group-eletrica') return 'rgba(113, 63, 18, 0.22)';
    if (kind === 'rmu' || kind === 'gerador' || kind === 'group-gerador') return 'rgba(51, 65, 85, 0.36)';
    if (kind === 'doghouse' || kind === 'panelroom') return 'rgba(30, 64, 175, 0.25)';
    return 'rgba(51, 65, 85, 0.22)';
  }
  // Clean executive architectural floor plan palette
  if (kind === 'datahall') return '#dceefb';
  if (kind === 'cag') return '#dff3ef';
  if (kind === 'fanwall') return '#e8eef5';
  if (kind === 'pdu') return '#eef2f6';
  if (kind === 'anel') return '#e2eff8';
  if (kind === 'eletrica') return '#fef3c7';
  if (kind === 'rmu') return '#e2e8f0';
  if (kind === 'gerador') return '#e5e7eb';
  if (kind === 'supercore' || kind === 'supercore-roof') return '#ede9fe';
  if (kind === 'doghouse' || kind === 'panelroom') return '#dbeafe';
  if (kind === 'shaft-roof') return '#e0f2fe';
  if (kind === 'apoio') return '#f1f5f9';
  return 'transparent';
}

function checkinMapBuildSvg(floorData, byZone, isDark, opts = {}) {
  const forPdf = Boolean(opts.forPdf);
  const vb = opts.vb || checkinMapState.vb || checkinMapDefaultViewBox(floorData);
  const paths = floorData.paths || {};
  const selectedId = forPdf ? '' : checkinMapState.selectedZoneId;
  const zoomFactor = (floorData.viewBox[2] || 1200) / Math.max(1, vb.w);
  const zones = floorData.zones || [];

  // 1. Clean architectural base fills underneath the real CAD walls (no fake overlapping borders)
  const baseFillZones = zones.filter(z => !z.composite && z.kind !== 'shaft');
  const baseRoomsSvg = baseFillZones.map(z => {
    const fill = checkinMapArchitecturalBaseFill(z.kind, isDark);
    if (!fill || fill === 'transparent') return '';
    return `<rect class="cm-arch-room cm-arch-${esc(z.kind)}" x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="0.5" fill="${fill}" />`;
  }).join('');

  // 2. DH Frames + centered Data Hall watermarks
  const dhOverlays = Object.entries(floorData.dhs || {}).map(([dh, b]) => {
    if (dh === 'CENTRAL') return '';
    const isFocused = !forPdf && checkinMapState.focusDh === dh;
    const dhMainZone = zones.find(z => z.dh === dh && (z.kind === 'datahall' || z.kind === 'cag'));
    const labelX = dhMainZone ? dhMainZone.x + dhMainZone.w / 2 : b.x + b.w / 2;
    const labelY = dhMainZone ? dhMainZone.y + dhMainZone.h / 2 + 5 : b.y + b.h / 2;
    const hasDhLit = zones.some(z => z.dh === dh && byZone.has(z.id));
    return `
      <g class="cm-dh-frame ${isFocused ? 'is-focused' : ''} ${hasDhLit ? 'has-lit' : ''}">
        <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="2" />
        <text x="${labelX.toFixed(1)}" y="${labelY.toFixed(1)}" class="cm-dh-watermark">${esc(dh)}</text>
      </g>`;
  }).join('');

  // 3. Interactive zones: idle clickable rooms + glowing status dots (pontinhos) where teams are
  const sortedZones = [...zones].sort((a, b) => {
    const aLit = byZone.has(a.id) ? 1 : 0;
    const bLit = byZone.has(b.id) ? 1 : 0;
    if (aLit !== bLit) return aLit - bLit;
    const aBig = (a.composite || a.kind === 'datahall' || a.kind === 'cag') ? 0 : 1;
    const bBig = (b.composite || b.kind === 'datahall' || b.kind === 'cag') ? 0 : 1;
    return aBig - bBig;
  });

  const pinScale = Math.max(0.38, Math.min(1.15, 1.18 / Math.sqrt(Math.max(1, zoomFactor))));

  const zoneSvg = sortedZones.map(z => {
    const bucket = byZone.get(z.id);
    const isSelected = selectedId === z.id;
    const cx = +(z.x + z.w / 2).toFixed(1);
    const cy = +(z.y + z.h / 2).toFixed(1);

    // Tamanho da fonte calculado para NUNCA vazar para fora das paredes da sala
    const maxFsByW = (z.w * 0.84) / Math.max(2.6, z.shortLabel.length * 0.58);
    const maxFsByH = z.h * 0.42;
    const fitFs = Math.min(3.8, maxFsByW, maxFsByH);
    const showRoomLabel = (checkinMapState.showAllLabels || forPdf)
      && z.kind !== 'datahall'
      && fitFs >= 1.35
      && (
        (zoomFactor >= 1.8 && ['fanwall', 'pdu', 'eletrica', 'rmu', 'gerador', 'doghouse', 'panelroom', 'supercore', 'apoio'].includes(z.kind))
        || (zoomFactor >= 2.8)
        || (forPdf && zoomFactor >= 1.5)
      );

    if (!bucket) {
      if (z.composite) return '';
      return `
        <g class="cm-zone cm-zone-idle ${isSelected ? 'is-selected' : ''}" data-zone-id="${esc(z.id)}"
           ${forPdf ? '' : `onclick="checkinMapSelectZone('${esc(z.id)}')" onmouseenter="checkinMapHoverZone(event, '${esc(z.id)}')" onmouseleave="checkinMapHideTooltip()"`}>
          <rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="0.8" />
          ${showRoomLabel ? `<text x="${cx}" y="${(cy + fitFs * 0.35).toFixed(1)}" font-size="${fitFs.toFixed(1)}" class="cm-zone-idle-label">${esc(z.shortLabel)}</text>` : ''}
        </g>`;
    }

    const meta = CHECKIN_MAP_STATUS_META[bucket.statusKey] || CHECKIN_MAP_STATUS_META.planned;
    const stroke = isDark ? meta.strokeDark : meta.stroke;
    const count = bucket.entries.length;
    const isRunning = bucket.statusKey === 'running';

    // Pontinho luminoso de status no centro da sala (sem pintar/cobrir a planta inteira)
    const dotR = +(Math.max(2.6, Math.min(6.4, 5.8 * pinScale))).toFixed(1);
    const haloR = +(dotR * 1.9).toFixed(1);
    const badgeVal = bucket.totalCrew > 0 ? String(bucket.totalCrew) : String(count);
    const dotFs = +(dotR * 1.05).toFixed(1);
    const tagFs = +(Math.max(2.4, Math.min(4.6, 4.4 * pinScale))).toFixed(1);
    const showPinTag = forPdf || zoomFactor >= 1.65 || isSelected;
    const tagText = `${z.shortLabel}${count > 1 ? ` (${count})` : ''}`;
    const tagW = +(Math.max(14 * pinScale, (tagText.length * tagFs * 0.56 + 4.4))).toFixed(1);
    const tagH = +(tagFs * 1.65).toFixed(1);
    const tagY = +(cy + dotR + 1.8 * pinScale).toFixed(1);

    return `
      <g class="cm-zone cm-zone-lit cm-status-${meta.key} ${isSelected ? 'is-selected' : ''} ${isRunning ? 'is-pulsing' : ''}"
         data-zone-id="${esc(z.id)}"
         ${forPdf ? '' : `onclick="checkinMapSelectZone('${esc(z.id)}')" onmouseenter="checkinMapHoverZone(event, '${esc(z.id)}')" onmouseleave="checkinMapHideTooltip()"`}>
        <rect class="cm-zone-hit" x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="1.2"
              fill="${isSelected ? (isDark ? 'rgba(56,189,248,0.16)' : 'rgba(2,132,199,0.10)') : 'transparent'}"
              stroke="${isSelected ? stroke : 'transparent'}"
              stroke-width="${isSelected ? 1.2 : 0}" />
        ${showRoomLabel && !showPinTag ? `<text x="${cx}" y="${(cy - dotR - 1.5).toFixed(1)}" font-size="${fitFs.toFixed(1)}" class="cm-zone-idle-label">${esc(z.shortLabel)}</text>` : ''}
        <circle class="cm-pin-halo" cx="${cx}" cy="${cy}" r="${haloR}" fill="${meta.color}" fill-opacity="${isRunning ? '0.26' : '0.16'}" />
        <circle class="cm-pin-dot" cx="${cx}" cy="${cy}" r="${dotR}"
                fill="${meta.color}" stroke="${isDark ? '#0f172a' : '#ffffff'}" stroke-width="${(1.25 * pinScale).toFixed(1)}" />
        <text x="${cx}" y="${(cy + dotFs * 0.35).toFixed(1)}" font-size="${dotFs}" class="cm-pin-count">${esc(badgeVal)}</text>
        ${bucket.hasProblem && bucket.statusKey !== 'suspended'
        ? `<circle cx="${(cx + dotR * 0.78).toFixed(1)}" cy="${(cy - dotR * 0.78).toFixed(1)}" r="${(dotR * 0.42).toFixed(1)}" fill="#dc2626" stroke="#ffffff" stroke-width="0.6" />`
        : ''}
        ${showPinTag ? `
          <rect class="cm-pin-tag-bg" x="${(cx - tagW / 2).toFixed(1)}" y="${tagY}" width="${tagW}" height="${tagH}" rx="${(tagH / 2).toFixed(1)}"
                fill="${isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.94)'}"
                stroke="${meta.color}" stroke-width="${(0.65 * pinScale).toFixed(1)}" />
          <text x="${cx}" y="${(tagY + tagH * 0.72).toFixed(1)}" font-size="${tagFs}" class="cm-pin-tag-txt" fill="${isDark ? '#f8fafc' : '#0f172a'}">${esc(tagText)}</text>
        ` : ''}
      </g>`;
  }).join('');

  return `
    <svg ${forPdf ? '' : 'id="checkinMapSvg"'} class="checkin-map-svg" viewBox="${vb.x.toFixed(1)} ${vb.y.toFixed(1)} ${vb.w.toFixed(1)} ${vb.h.toFixed(1)}" preserveAspectRatio="xMidYMid meet">
      <defs>
        <filter id="cmGlowActive" x="-35%" y="-35%" width="170%" height="170%">
          <feDropShadow dx="0" dy="0" stdDeviation="2.2" flood-color="#0284c7" flood-opacity="0.55" />
        </filter>
        <filter id="cmPillShadow" x="-25%" y="-25%" width="150%" height="150%">
          <feDropShadow dx="0" dy="0.8" stdDeviation="1.1" flood-color="#0f172a" flood-opacity="0.28" />
        </filter>
      </defs>
      <g class="cm-arch-fills">${baseRoomsSvg}</g>
      <g class="cm-cad-layer">
        ${paths.outline ? `<path class="cm-cad-outline" d="${paths.outline}" />` : ''}
        ${paths.projection ? `<path class="cm-cad-projection" d="${paths.projection}" />` : ''}
        ${paths.walls ? `<path class="cm-cad-walls" d="${paths.walls}" />` : ''}
      </g>
      <g class="cm-dh-frames">${dhOverlays}</g>
      <g class="cm-zones-layer">${zoneSvg}</g>
    </svg>
  `;
}

function checkinMapRenderSidebar(floorData, byZone, activeBuckets, unmapped, otherFloorCount = 0) {
  const otherFloorKey = checkinMapState.floor === 'cobertura' ? 'terreo' : 'cobertura';
  const otherFloorName = otherFloorKey === 'cobertura' ? 'Cobertura' : 'Térreo';
  const otherFloorBanner = otherFloorCount > 0
    ? `<div class="cm-other-floor-banner">
        <span>Há <strong>${otherFloorCount}</strong> atividade(s) no pavimento <strong>${otherFloorName}</strong>.</span>
        <button class="button button-outline compact" onclick="checkinMapSetFloor('${otherFloorKey}')">Ver ${otherFloorName}</button>
      </div>`
    : '';

  const selectedId = checkinMapState.selectedZoneId;
  if (selectedId && floorData) {
    const bucket = byZone.get(selectedId);
    const zone = bucket?.zone || floorData.zones.find(z => z.id === selectedId);
    if (zone) {
      const entries = bucket?.entries || [];
      const meta = bucket ? (CHECKIN_MAP_STATUS_META[bucket.statusKey] || CHECKIN_MAP_STATUS_META.planned) : null;
      const totalPlanned = bucket?.totalPlanned || 0;
      const totalExecuted = bucket?.totalExecuted || 0;
      const pct = totalPlanned > 0 ? Math.min(100, Math.round((totalExecuted / totalPlanned) * 100)) : (totalExecuted > 0 ? 100 : 0);

      return `
        <div class="cm-side-head">
          <button class="cm-back-btn" onclick="checkinMapSelectZone('')">← Todas as frentes</button>
          <span class="cm-dh-chip">${esc(zone.dh)}</span>
        </div>
        <div class="cm-side-zone-title">
          <h3>${esc(zone.label)}</h3>
          ${meta ? `<span class="cm-status-pill" style="background:${meta.color}">${esc(meta.label)}</span>` : '<span class="cm-status-pill muted">Sem atividade hoje</span>'}
        </div>
        ${entries.length ? `
          <div class="cm-side-metrics">
            <div><small>ATIVIDADES</small><strong>${entries.length}</strong></div>
            <div><small>EFETIVO</small><strong>${bucket.totalCrew}</strong></div>
            <div><small>AVANÇO</small><strong>${pct}%</strong></div>
          </div>
          <div class="cm-progress-bar"><span style="width:${pct}%"></span></div>
          <div class="cm-activity-list">
            ${entries.map(e => checkinMapRenderActivityCard(e)).join('')}
          </div>
        ` : `
          <div class="cm-side-empty">
            <p>Nenhuma atividade registrada neste local para ${checkinFormatDate(checkinSelectedDate)}.</p>
            <button class="button button-outline compact" onclick="checkinMapQuickAddExtra('${esc(zone.dh)}', '${esc(zone.label)}')">+ Planejar atividade aqui</button>
          </div>
        `}
      `;
    }
  }

  if (!activeBuckets.length && !unmapped.length) {
    return `
      <div class="cm-side-head"><strong>Frentes no pavimento (${checkinMapState.floor === 'cobertura' ? 'Cobertura' : 'Térreo'})</strong></div>
      ${otherFloorBanner}
      <div class="cm-side-empty">
        <p>Nenhuma atividade encontrada neste pavimento para os filtros selecionados em ${checkinFormatDate(checkinSelectedDate)}.</p>
      </div>
    `;
  }

  return `
    <div class="cm-side-head">
      <strong>Locais com atividade (${activeBuckets.length})</strong>
      <small>Clique para focar no mapa</small>
    </div>
    ${otherFloorBanner}
    <div class="cm-zone-list">
      ${activeBuckets.map(b => {
    const meta = CHECKIN_MAP_STATUS_META[b.statusKey] || CHECKIN_MAP_STATUS_META.planned;
    const discs = [...b.disciplines].join(' · ');
    return `
          <button class="cm-zone-list-item" onclick="checkinMapFlyToZone('${esc(b.zone.id)}')">
            <span class="cm-item-dot" style="background:${meta.color};box-shadow:0 0 8px ${meta.glow}"></span>
            <div class="cm-item-body">
              <div class="cm-item-top">
                <strong>${esc(b.zone.label)}</strong>
                <span class="cm-item-dh">${esc(b.zone.dh)}</span>
              </div>
              <div class="cm-item-meta">
                <span style="color:${meta.color};font-weight:750">${esc(meta.short)}</span>
                <span>${b.entries.length} ativ.</span>
                ${b.totalCrew ? `<span>👷 ${b.totalCrew}</span>` : ''}
                ${discs ? `<span>${esc(discs)}</span>` : ''}
                ${b.hasProblem ? '<span class="cm-item-alert">⚠️ Desvio</span>' : ''}
              </div>
            </div>
          </button>`;
  }).join('')}
    </div>
    ${unmapped.length ? `
      <div class="cm-unmapped-box">
        <strong>Outras atividades sem sala identificada (${unmapped.length})</strong>
        ${unmapped.map(e => checkinMapRenderActivityCard(e)).join('')}
      </div>
    ` : ''}
  `;
}

function checkinMapRenderActivityCard(e) {
  const meta = CHECKIN_MAP_STATUS_META[e.statusKey] || CHECKIN_MAP_STATUS_META.planned;
  const a = e.activity;
  const r = e.report;
  const unit = a.unit || 'm';
  const ci = a.checkinAt ? checkinFormatTime(a.checkinAt) : '';
  const co = a.checkoutAt ? checkinFormatTime(a.checkoutAt) : '';
  const problem = a.problemCode ? (typeof checkinProblemLabel === 'function' ? checkinProblemLabel(a.problemCode, a.problemOther) : a.problemCode) : '';

  return `
    <article class="cm-act-card" style="border-left-color:${meta.color}">
      <div class="cm-act-top">
        <span class="cm-act-status" style="color:${meta.color}">${esc(meta.label)}</span>
        <span class="cm-act-disc">${esc(e.discipline || 'Geral')} · ${e.shift === 'Noturno' ? '🌙' : '☀️'} ${esc(e.shift)}</span>
      </div>
      <h4>${esc(a.activity || 'Atividade sem descrição')}</h4>
      <div class="cm-act-loc">📍 ${esc(a.location || r.dh || 'Local não informado')}</div>
      <div class="cm-act-meta">
        <span>👤 ${esc(r.engineer || 'A definir')}</span>
        ${e.contractor ? `<span>🏢 ${esc(e.contractor)}</span>` : ''}
        ${e.crew ? `<span>👷 ${e.crew} pessoa(s)</span>` : ''}
      </div>
      <div class="cm-act-nums">
        <span>Prev: <strong>${checkinNumber(e.planned)} ${esc(unit)}</strong></span>
        <span>Exec: <strong>${checkinNumber(e.executed)} ${esc(unit)}</strong></span>
        ${ci ? `<span>Entrada: <strong>${ci}</strong></span>` : ''}
        ${co ? `<span>Saída: <strong>${co}</strong></span>` : ''}
      </div>
      ${problem ? `<div class="cm-act-problem">⚠️ ${esc(problem)}</div>` : ''}
      ${a.notes ? `<div class="cm-act-notes">${esc(a.notes)}</div>` : ''}
      <div class="cm-act-actions">
        <button class="button button-outline compact" onclick="checkinMapOpenInDaily('${esc(r.workDate)}', '${esc(r.dh)}')">Abrir no Diário</button>
      </div>
    </article>
  `;
}

/* ================= Interações do Mapa ================= */

function checkinMapSetFloor(floor) {
  checkinMapState.floor = floor === 'cobertura' ? 'cobertura' : 'terreo';
  checkinMapState.selectedZoneId = '';
  const fd = checkinMapState.data[checkinMapState.floor];
  if (fd) checkinMapState.vb = checkinMapTargetViewBox(fd, checkinMapState.focusDh);
  renderCheckIn();
}

function checkinMapSetDay(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(String(value).trim())) return;
  checkinSelectedDate = String(value).trim();
  checkinSyncCarryoverFromPreviousDay(checkinSelectedDate, { persist: true }).then(() => renderCheckIn());
}

function checkinMapSetFilter(key, value) {
  if (key === 'discipline') checkinDisciplineFilter = value;
  if (key === 'shift') checkinShiftFilter = value;
  if (key === 'engineer') checkinEngineerFilter = value;
  if (key === 'company') checkinCompanyFilter = value;
  renderCheckIn();
}

function checkinMapSetStatusFilter(value) {
  checkinMapState.statusFilter = value || '';
  renderCheckIn();
}

function checkinMapSetSearch(value) {
  checkinMapState.search = value || '';
  renderCheckIn();
}

function checkinMapFocusDh(dh) {
  checkinMapState.focusDh = dh || '';
  checkinDhFilter = dh || '';
  checkinMapState.selectedZoneId = '';
  const fd = checkinMapState.data[checkinMapState.floor];
  if (fd) checkinMapState.vb = checkinMapTargetViewBox(fd, checkinMapState.focusDh);
  renderCheckIn();
}

function checkinMapSelectZone(zoneId) {
  if (checkinMapState.dragMoved) return;
  checkinMapState.selectedZoneId = zoneId || '';
  renderCheckIn();
}

function checkinMapFlyToZone(zoneId) {
  const fd = checkinMapState.data[checkinMapState.floor];
  const zone = fd?.zones?.find(z => z.id === zoneId);
  checkinMapState.selectedZoneId = zoneId;
  if (zone && fd) {
    const def = checkinMapDefaultViewBox(fd);
    const padX = Math.max(45, zone.w * 1.1);
    const padY = Math.max(24, zone.h * 1.5);
    const targetW = Math.min(def.w, Math.max(180, zone.w + padX * 2));
    const targetH = targetW * (def.h / def.w);
    const cx = zone.x + zone.w / 2;
    const cy = zone.y + zone.h / 2;
    checkinMapState.vb = {
      x: Math.max(def.x, Math.min(def.x + def.w - targetW, cx - targetW / 2)),
      y: Math.max(def.y, Math.min(def.y + def.h - targetH, cy - targetH / 2)),
      w: targetW,
      h: targetH
    };
  }
  renderCheckIn();
}

function checkinMapToggleTheme() {
  checkinMapState.theme = checkinMapState.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('obraflow_checkin_map_theme_v2', checkinMapState.theme); } catch (_) { }
  renderCheckIn();
}

function checkinMapToggleLabels() {
  checkinMapState.showAllLabels = !checkinMapState.showAllLabels;
  renderCheckIn();
}

function checkinMapApplySvgViewBox() {
  const svg = document.getElementById('checkinMapSvg');
  const vb = checkinMapState.vb;
  if (svg && vb) {
    svg.setAttribute('viewBox', `${vb.x.toFixed(1)} ${vb.y.toFixed(1)} ${vb.w.toFixed(1)} ${vb.h.toFixed(1)}`);
  }
}

let checkinMapZoomRefreshTimer = null;

function checkinMapRefreshSvg() {
  const stage = document.getElementById('checkinMapStage');
  const fd = checkinMapState.data[checkinMapState.floor];
  if (!stage || !fd) return;
  const allEntries = checkinMapCollectFilteredEntries();
  const { byZone } = checkinMapBuildZoneIndex(allEntries, fd);
  const isDark = checkinMapState.theme === 'dark';
  const oldSvg = document.getElementById('checkinMapSvg');
  if (oldSvg) {
    oldSvg.outerHTML = checkinMapBuildSvg(fd, byZone, isDark);
  }
}

function checkinMapZoom(factor, clientX = null, clientY = null) {
  const fd = checkinMapState.data[checkinMapState.floor];
  if (!fd) return;
  const def = checkinMapDefaultViewBox(fd);
  const vb = checkinMapState.vb || { ...def };
  const newW = Math.max(def.w * 0.08, Math.min(def.w, vb.w * factor));
  const newH = newW * (def.h / def.w);

  let rx = 0.5, ry = 0.5;
  const svg = document.getElementById('checkinMapSvg');
  if (svg && clientX !== null && clientY !== null) {
    const rect = svg.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      rx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      ry = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    }
  }
  const anchorX = vb.x + vb.w * rx;
  const anchorY = vb.y + vb.h * ry;
  checkinMapState.vb = {
    x: Math.max(def.x - 20, Math.min(def.x + def.w - newW + 20, anchorX - newW * rx)),
    y: Math.max(def.y - 20, Math.min(def.y + def.h - newH + 20, anchorY - newH * ry)),
    w: newW,
    h: newH
  };
  checkinMapApplySvgViewBox();
  clearTimeout(checkinMapZoomRefreshTimer);
  checkinMapZoomRefreshTimer = setTimeout(checkinMapRefreshSvg, 120);
}

function checkinMapResetZoom() {
  const fd = checkinMapState.data[checkinMapState.floor];
  if (!fd) return;
  checkinMapState.focusDh = '';
  checkinDhFilter = '';
  checkinMapState.vb = checkinMapDefaultViewBox(fd);
  renderCheckIn();
}

function checkinMapOnWheel(event) {
  event.preventDefault();
  const factor = event.deltaY < 0 ? 0.84 : 1.18;
  checkinMapZoom(factor, event.clientX, event.clientY);
}

function checkinMapOnPointerDown(event) {
  if (event.button !== 0) return;
  if (event.target && event.target.closest && event.target.closest('button, a, input, select')) return;
  const fd = checkinMapState.data[checkinMapState.floor];
  if (!fd) return;
  checkinMapState.dragging = true;
  checkinMapState.dragMoved = false;
  checkinMapState.dragStart = {
    pointerId: event.pointerId,
    clientX: event.clientX,
    clientY: event.clientY,
    vb: { ...(checkinMapState.vb || checkinMapDefaultViewBox(fd)) }
  };
}

function checkinMapOnPointerMove(event) {
  if (!checkinMapState.dragging || !checkinMapState.dragStart) return;
  // Se o botão esquerdo do mouse não estiver pressionado, encerra o arraste imediatamente
  if (event.pointerType === 'mouse' && (event.buttons & 1) === 0) {
    checkinMapOnPointerUp(event);
    return;
  }
  const svg = document.getElementById('checkinMapSvg');
  const stage = document.getElementById('checkinMapStage');
  if (!svg) return;
  const rect = svg.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dxPx = event.clientX - checkinMapState.dragStart.clientX;
  const dyPx = event.clientY - checkinMapState.dragStart.clientY;
  if (!checkinMapState.dragMoved && Math.hypot(dxPx, dyPx) > 6) {
    checkinMapState.dragMoved = true;
    if (stage) {
      stage.classList.add('is-dragging');
      try { stage.setPointerCapture(event.pointerId); } catch (_) { }
    }
  }
  if (!checkinMapState.dragMoved) return;
  const svb = checkinMapState.dragStart.vb;
  checkinMapState.vb = {
    x: svb.x - (dxPx / rect.width) * svb.w,
    y: svb.y - (dyPx / rect.height) * svb.h,
    w: svb.w,
    h: svb.h
  };
  checkinMapApplySvgViewBox();
}

function checkinMapOnPointerUp(event) {
  const stage = document.getElementById('checkinMapStage');
  if (stage) {
    stage.classList.remove('is-dragging');
    if (event && event.pointerId != null) {
      try { if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId); } catch (_) { }
    }
  }
  checkinMapState.dragging = false;
  checkinMapState.dragStart = null;
  setTimeout(() => { checkinMapState.dragMoved = false; }, 30);
}

if (typeof window !== 'undefined' && !window.__checkinMapGlobalDragGuard) {
  window.__checkinMapGlobalDragGuard = true;
  window.addEventListener('pointerup', checkinMapOnPointerUp);
  window.addEventListener('blur', checkinMapOnPointerUp);
}

function checkinMapExportPdf() {
  const floorKey = checkinMapState.floor === 'cobertura' ? 'cobertura' : 'terreo';
  const floorData = checkinMapState.data[floorKey];
  if (!floorData) {
    if (typeof showToast === 'function') showToast('Aguarde o carregamento da planta antes de exportar o PDF.', 'warning');
    return;
  }

  const allEntries = checkinMapCollectFilteredEntries();
  const { byZone, unmapped } = checkinMapBuildZoneIndex(allEntries, floorData);
  const activeBuckets = [...byZone.values()].sort((a, b) => b.priority - a.priority || b.entries.length - a.entries.length);
  const floorEntries = allEntries.filter(e => e.floor === floorKey);

  const runningTotal = floorEntries.filter(e => e.statusKey === 'running').length;
  const completeTotal = floorEntries.filter(e => e.statusKey === 'complete').length;
  const partialTotal = floorEntries.filter(e => e.statusKey === 'partial').length;
  const suspendedTotal = floorEntries.filter(e => e.statusKey === 'suspended').length;
  const plannedTotal = floorEntries.filter(e => e.statusKey === 'planned').length;
  const totalCrew = floorEntries.reduce((s, e) => s + e.crew, 0);

  const exportVb = checkinMapState.vb || checkinMapTargetViewBox(floorData, checkinMapState.focusDh);
  const svgMarkup = checkinMapBuildSvg(floorData, byZone, false, { forPdf: true, vb: exportVb });

  const filterChips = [
    `Data: ${checkinFormatDate(checkinSelectedDate)}`,
    `Pavimento: ${floorKey === 'cobertura' ? 'Cobertura' : 'Térreo'}`,
    `Recorte: ${checkinMapState.focusDh || 'Site Geral (DH 01 a DH 10)'}`,
    checkinShiftFilter ? `Turno: ${checkinShiftFilter}` : '',
    checkinDisciplineFilter ? `Disciplina: ${checkinDisciplineFilter}` : '',
    checkinCompanyFilter ? `Empresa: ${checkinCompanyFilter}` : '',
    checkinEngineerFilter ? `Engenheiro: ${checkinEngineerFilter}` : '',
    checkinMapState.statusFilter ? `Status: ${CHECKIN_MAP_STATUS_META[checkinMapState.statusFilter]?.label || checkinMapState.statusFilter}` : ''
  ].filter(Boolean);

  const rowsHtml = activeBuckets.flatMap(b => {
    const meta = CHECKIN_MAP_STATUS_META[b.statusKey] || CHECKIN_MAP_STATUS_META.planned;
    return b.entries.map(e => {
      const a = e.activity;
      const r = e.report;
      const eMeta = CHECKIN_MAP_STATUS_META[e.statusKey] || meta;
      const unit = a.unit || 'm';
      const ci = a.checkinAt ? checkinFormatTime(a.checkinAt) : '—';
      const co = a.checkoutAt ? checkinFormatTime(a.checkoutAt) : '—';
      return `
        <tr>
          <td><strong>${esc(b.zone.label)}</strong><div class="sub">${esc(b.zone.dh)}</div></td>
          <td><span class="dot" style="background:${eMeta.color}"></span>${esc(eMeta.short)}</td>
          <td>${esc(a.activity || '—')}${a.notes ? `<div class="sub">${esc(a.notes)}</div>` : ''}</td>
          <td>${esc(e.discipline || '—')}</td>
          <td>${esc(r.engineer || '—')}</td>
          <td>${esc(e.contractor || '—')}</td>
          <td class="num">${e.crew || 0}</td>
          <td class="num">${checkinNumber(e.planned)} / ${checkinNumber(e.executed)} ${esc(unit)}</td>
          <td class="num">${ci} – ${co}</td>
        </tr>`;
    });
  }).join('');

  const unmappedRowsHtml = unmapped.map(e => {
    const a = e.activity;
    const r = e.report;
    const eMeta = CHECKIN_MAP_STATUS_META[e.statusKey] || CHECKIN_MAP_STATUS_META.planned;
    const unit = a.unit || 'm';
    return `
      <tr>
        <td><strong>${esc(a.location || 'Local não mapeado')}</strong><div class="sub">${esc(r.dh || '—')}</div></td>
        <td><span class="dot" style="background:${eMeta.color}"></span>${esc(eMeta.short)}</td>
        <td>${esc(a.activity || '—')}</td>
        <td>${esc(e.discipline || '—')}</td>
        <td>${esc(r.engineer || '—')}</td>
        <td>${esc(e.contractor || '—')}</td>
        <td class="num">${e.crew || 0}</td>
        <td class="num">${checkinNumber(e.planned)} / ${checkinNumber(e.executed)} ${esc(unit)}</td>
        <td class="num">—</td>
      </tr>`;
  }).join('');

  const nowStr = new Date().toLocaleString('pt-BR');
  const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>Mapa Iluminado — ${esc(floorData.title)} (${checkinFormatDate(checkinSelectedDate)})</title>
<style>
  @page { size: landscape; margin: 8mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body { margin: 0; font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; color: #0f172a; background: #fff; }
  .print-bar { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 14px; background: #0f172a; color: #fff; }
  .print-bar button { border: 0; border-radius: 7px; padding: 7px 14px; font-weight: 700; cursor: pointer; font-size: 13px; }
  .print-bar .btn-print { background: #16a34a; color: #fff; }
  .print-bar .btn-close { background: #334155; color: #fff; }
  .sheet { padding: 10px 14px; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 8px; }
  .head h1 { margin: 0; font-size: 16px; letter-spacing: -0.01em; }
  .head .sub-title { font-size: 11px; color: #475569; margin-top: 2px; }
  .chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 5px; }
  .chip { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 999px; padding: 2px 8px; font-size: 10px; font-weight: 600; color: #334155; }
  .kpis { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 7px; padding: 4px 10px; font-size: 11px; display: inline-flex; align-items: center; gap: 5px; background: #f8fafc; }
  .kpi i { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
  .map-box { border: 1px solid #cbd5e1; border-radius: 8px; background: #f8fafc; overflow: hidden; height: 480px; display: flex; align-items: center; justify-content: center; }
  .map-box svg { width: 100%; height: 100%; display: block; }
  .cm-arch-room { stroke: none; }
  .cm-cad-outline { fill: none; stroke: #94a3b8; stroke-width: 0.6; vector-effect: non-scaling-stroke; }
  .cm-cad-projection { fill: none; stroke: #64748b; stroke-width: 0.55; stroke-dasharray: 3 2; vector-effect: non-scaling-stroke; }
  .cm-cad-walls { fill: none; stroke: #1e293b; stroke-width: 1.05; vector-effect: non-scaling-stroke; }
  .cm-dh-frame rect { fill: none; stroke: rgba(71,85,105,0.35); stroke-width: 0.7; stroke-dasharray: 4 3; }
  .cm-dh-watermark { fill: rgba(15,23,42,0.22); font-size: 14px; font-weight: 900; text-anchor: middle; letter-spacing: 0.06em; }
  .cm-zone-idle rect { fill: transparent; stroke: none; }
  .cm-zone-idle-label { fill: rgba(30,41,59,0.72); font-weight: 700; text-anchor: middle; }
  .cm-pin-count { fill: #fff; font-weight: 800; text-anchor: middle; }
  .cm-pin-tag-txt { font-weight: 700; text-anchor: middle; }
  .legend { display: flex; gap: 14px; flex-wrap: wrap; align-items: center; font-size: 10.5px; color: #334155; margin-top: 6px; padding: 5px 8px; background: #f8fafc; border-radius: 6px; border: 1px solid #e2e8f0; }
  .legend span { display: inline-flex; align-items: center; gap: 5px; font-weight: 600; }
  .legend i { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }
  .table-wrap { margin-top: 14px; page-break-before: always; }
  .table-wrap h2 { margin: 0 0 6px; font-size: 13px; color: #0f172a; }
  table { width: 100%; border-collapse: collapse; font-size: 10px; }
  th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; vertical-align: top; }
  th { background: #0f172a; color: #fff; font-weight: 700; }
  tr:nth-child(even) td { background: #f8fafc; }
  td.num { text-align: right; white-space: nowrap; }
  td .sub { font-size: 9px; color: #64748b; margin-top: 1px; }
  .dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 4px; vertical-align: middle; }
  @media print {
    .print-bar { display: none !important; }
    .sheet { padding: 0; }
    .map-box { height: 148mm; }
  }
</style>
</head>
<body>
  <div class="print-bar">
    <button class="btn-print" onclick="window.print()">🖨️ Imprimir / Salvar PDF</button>
    <button class="btn-close" onclick="window.close()">Fechar</button>
  </div>
  <div class="sheet">
    <div class="head">
      <div>
        <h1>DataCenter Omnia (DC01) — Mapa Iluminado de Frentes</h1>
        <div class="sub-title">${esc(floorData.title)} · Gerado em ${esc(nowStr)}</div>
        <div class="chips">${filterChips.map(c => `<span class="chip">${esc(c)}</span>`).join('')}</div>
      </div>
      <div style="text-align:right;font-size:11px;color:#475569">
        <strong>${activeBuckets.length}</strong> local(is) iluminado(s)<br/>
        <strong>${floorEntries.length}</strong> atividade(s) · <strong>${totalCrew}</strong> pessoas
      </div>
    </div>
    <div class="kpis">
      <span class="kpi"><i style="background:#0284c7"></i> <strong>${runningTotal}</strong> em campo</span>
      <span class="kpi"><i style="background:#16a34a"></i> <strong>${completeTotal}</strong> concluídas</span>
      <span class="kpi"><i style="background:#d97706"></i> <strong>${partialTotal}</strong> parciais</span>
      <span class="kpi"><i style="background:#dc2626"></i> <strong>${suspendedTotal}</strong> desvios</span>
      <span class="kpi"><i style="background:#6366f1"></i> <strong>${plannedTotal}</strong> planejadas</span>
      <span class="kpi">👷 <strong>${totalCrew}</strong> pessoas</span>
    </div>
    <div class="map-box">${svgMarkup}</div>
    <div class="legend">
      <span><i style="background:#0284c7"></i> Em andamento (Check-in)</span>
      <span><i style="background:#16a34a"></i> Concluído (Check-out)</span>
      <span><i style="background:#d97706"></i> Parcial</span>
      <span><i style="background:#dc2626"></i> Suspenso / Desvio</span>
      <span><i style="background:#6366f1"></i> Planejado</span>
      <span style="margin-left:auto;color:#64748b;font-weight:500">Os números nos pontinhos indicam o efetivo (ou nº de atividades quando efetivo = 0).</span>
    </div>
    ${(rowsHtml || unmappedRowsHtml) ? `
      <div class="table-wrap">
        <h2>Detalhamento das Frentes no Mapa (${floorEntries.length})</h2>
        <table>
          <thead>
            <tr>
              <th>Local / DH</th>
              <th>Status</th>
              <th>Atividade</th>
              <th>Disciplina</th>
              <th>Engenheiro</th>
              <th>Empresa</th>
              <th>Efetivo</th>
              <th>Prev / Exec</th>
              <th>Horário</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}${unmappedRowsHtml}</tbody>
        </table>
      </div>
    ` : ''}
  </div>
  <script>setTimeout(() => { try { window.print(); } catch (_) {} }, 350);</script>
</body>
</html>`;

  const w = window.open('', '_blank', 'width=1280,height=840');
  if (!w) {
    if (typeof showToast === 'function') showToast('Permita pop-ups no navegador para abrir o PDF do Mapa Iluminado.', 'warning');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}

function checkinMapHoverZone(event, zoneId) {
  const tip = document.getElementById('checkinMapTooltip');
  const stage = document.getElementById('checkinMapStage');
  const fd = checkinMapState.data[checkinMapState.floor];
  if (!tip || !stage || !fd) return;
  const zone = fd.zones.find(z => z.id === zoneId);
  if (!zone) return;

  const entries = checkinMapCollectFilteredEntries();
  const { byZone } = checkinMapBuildZoneIndex(entries, fd);
  const bucket = byZone.get(zoneId);
  const stageRect = stage.getBoundingClientRect();
  const left = Math.min(stageRect.width - 245, Math.max(8, event.clientX - stageRect.left + 14));
  const top = Math.min(stageRect.height - 95, Math.max(8, event.clientY - stageRect.top + 14));

  if (bucket) {
    const meta = CHECKIN_MAP_STATUS_META[bucket.statusKey] || CHECKIN_MAP_STATUS_META.planned;
    const first = bucket.entries[0]?.activity?.activity || '';
    tip.innerHTML = `
      <div class="cm-tip-head"><strong>${esc(zone.label)}</strong><span>${esc(zone.dh)}</span></div>
      <div class="cm-tip-status" style="color:${meta.color}">● ${esc(meta.label)} · ${bucket.entries.length} atividade(s)${bucket.totalCrew ? ` · ${bucket.totalCrew} pessoas` : ''}</div>
      ${first ? `<div class="cm-tip-desc">${esc(first.slice(0, 95))}${first.length > 95 ? '…' : ''}</div>` : ''}
    `;
  } else {
    tip.innerHTML = `
      <div class="cm-tip-head"><strong>${esc(zone.label)}</strong><span>${esc(zone.dh)}</span></div>
      <div class="cm-tip-muted">Sem atividade registrada hoje</div>
    `;
  }
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
  tip.style.display = 'block';
}

function checkinMapHideTooltip() {
  const tip = document.getElementById('checkinMapTooltip');
  if (tip) tip.style.display = 'none';
}

function checkinMapOpenInDaily(workDate, dh) {
  if (workDate) checkinSelectedDate = workDate;
  if (dh) checkinDhFilter = dh;
  checkinActiveTab = 'diario';
  renderCheckIn();
}

function checkinMapQuickAddExtra(dh, locationLabel) {
  if (dh && dh !== 'CENTRAL') checkinDhFilter = dh;
  if (typeof checkinOpenStandaloneExtra === 'function') {
    checkinOpenStandaloneExtra().then(() => {
      const locInput = document.querySelector('#modalRoot input[name="location"]');
      if (locInput && locationLabel) locInput.value = locationLabel;
    });
  }
}

/* ================= Lista Suspensa Padronizada de Locais ================= */

function checkinMapStandardLocations(dh = '') {
  const normDh = checkinMapNormalizeDh(dh);
  const n = normDh ? Number(normDh.replace(/\D+/g, '')) : 0;
  const pad = n ? String(n).padStart(2, '0') : 'XX';
  const list = [];

  if (n >= 1 && n <= 10) {
    list.push(
      `Data Hall ${pad}`,
      `Fan Wall ${pad}A`,
      `Fan Wall ${pad}B`,
      `Corredor PDU ${pad}`,
      `SUPERCORE`,
      `Corredor Gerador`,
      `Salas Elétricas`,
      `Salas RMUs`
    );
    for (let i = 1; i <= 6; i++) list.push(`Sala Elétrica ${n}.${i}`);
    for (let i = 1; i <= 6; i++) list.push(`Sala RMU ${n}.${i}`);
    if (n === 3) list.push('Sala Elétrica Z.1', 'Sala RMU Z.1', 'SC. 01');
    if (n === 4) list.push('Sala Elétrica Z.2', 'Sala RMU Z.2', 'SCNR A');
    list.push(
      `Cobertura - CAG ${n} / Chillers`,
      `Cobertura - Anel Principal`,
      n % 2 === 1 ? `Cobertura - CAG Norte / Shafts Norte` : `Cobertura - CAG Sul / Shafts Sul`,
      `Cobertura - Supercore`,
      `Panel Room ${pad}`,
      `Dog House ${pad}A`,
      `Dog House ${pad}B`,
      `Dog House ${pad}D-C`,
      `Dog House ${pad}E`,
      `Dog House ${pad}F`
    );
  } else {
    list.push(
      'CORREDOR PDU',
      'SALAS ELÉTRICAS',
      'SALAS RMUS',
      'CORREDOR GERADOR',
      'SUPERCORE',
      'Fan Wall A',
      'Fan Wall B',
      'Cobertura - Chillers / CAG',
      'Cobertura - Anel Principal',
      'Cobertura - CAG Norte / Shafts Norte',
      'Cobertura - CAG Sul / Shafts Sul',
      'Cobertura - Dog Houses',
      'Sala Elétrica Z.1',
      'Sala Elétrica Z.2',
      'Sala RMU Z.1',
      'Sala RMU Z.2',
      'SCNR A'
    );
  }
  return list;
}

function checkinMapUpdateLocationDatalist(selectEl, datalistId) {
  const dl = document.getElementById(datalistId);
  if (!dl) return;
  const dh = selectEl?.value || '';
  const std = checkinMapStandardLocations(dh);
  const extra = typeof checkinExtraSubAreas === 'function' ? checkinExtraSubAreas().map(s => s.name) : [];
  const merged = [...new Set([...std, ...extra])];
  dl.innerHTML = merged.map(v => `<option value="${esc(v)}">`).join('');
}
