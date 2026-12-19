/* ==========================================================================
   OBRAFLOW — CONTROLE OPERACIONAL DE SPOOLS & TUBULAÇÕES
   Os setores exibidos no aplicativo são lidos dos dados da planilha.
   Subir Planilha · Baixar Planilha Atualizada · Filtros Avançados · Campo DH
   ========================================================================== */

const SPOOL_STORE_KEY = 'obraflow_spools_v5';
const SPOOL_CHILLER_STORE_KEY = 'obraflow_chiller_spools_v1';
const SPOOL_CHILLER_META_KEY = 'spool_chiller_registry_v1';
const SPOOL_SUPPORT_STORE_KEY = 'obraflow_spool_supports_v1';
const SPOOL_ISO_STORE_KEY = 'obraflow_spool_isometrics_v1';
const SPOOL_SYNC_STATE_KEY = 'obraflow_spool_sync_state_v1';
const SPOOL_REMOTE_UPDATED_AT_KEY = 'obraflow_spool_remote_updated_at_v1';
const SPOOL_ITEM_SYNC_QUEUE_KEY = 'obraflow_spool_item_sync_queue_v1';
const SPOOL_ITEM_SYNC_PREFIX = 'spool_item_v1.';
const SPOOL_DELETED_STORE_KEY = 'obraflow_spool_deleted_v1';
const SPOOL_BACKUP_STORE_KEY = 'obraflow_spool_backups_v1';
const SPOOL_MASS_DELETE_MINIMUM = 25;
const SPOOL_REMOTE_SAVE_DELAY_MS = 1200;
const SPOOL_MOBILE_PAGE_SIZE = 80;
const SPOOL_DESKTOP_PAGE_SIZE = 160;
try {
  localStorage.removeItem('obraflow_spools_v4');
  localStorage.removeItem('obraflow_spools_v3');
  localStorage.removeItem('obraflow_spools_v2');
} catch (e) { }
const SPOOL_LOG_KEY = 'obraflow_spool_daily_log_v4';

// Normalização universal de Data Hall (DH): 'DH 4', 'dh04', '4', 'DH-04' -> 'DH 04'
function normalizeDh(rawDh) {
  if (!rawDh) return 'DH 04';
  const str = String(rawDh).trim();
  const match = str.match(/(\d+)/);
  if (match) {
    const num = parseInt(match[1], 10);
    return `DH ${String(num).padStart(2, '0')}`;
  }
  if (/^dh/i.test(str)) {
    return str.toUpperCase();
  }
  return str || 'DH 04';
}

// Aceita 10, 10 pol, 10 polegadas ou 10" e grava sempre com o símbolo de polegada.
function spoolNormalizeDiameter(rawDiameter) {
  let value = String(rawDiameter || '').trim();
  if (!value) return '';
  value = value
    .replace(/[″”]/g, '"')
    .replace(/\s*(?:polegadas?|pol\.?)\s*$/i, '"')
    .replace(/\s*"\s*$/, '"')
    .trim();
  if (!value.endsWith('"') && /\d/.test(value)) value += '"';
  return value;
}

const SPOOL_DN_TO_INCHES = {
  15: 0.5,
  20: 0.75,
  25: 1,
  32: 1.25,
  40: 1.5,
  50: 2,
  65: 2.5,
  80: 3,
  100: 4,
  125: 5,
  150: 6,
  200: 8,
  250: 10,
  300: 12,
  350: 14,
  400: 16,
  450: 18,
  500: 20,
  600: 24
};

function spoolDiameterInches(rawDiameter) {
  if (typeof rawDiameter === 'number') {
    return Number.isFinite(rawDiameter) && rawDiameter > 0 ? rawDiameter : null;
  }
  const str = String(rawDiameter || '').trim();
  if (!str) return null;
  const upper = str.toUpperCase().replace(',', '.');
  const dnMatch = upper.match(/\bDN\s*(\d{2,3})\b/);
  if (dnMatch) {
    const mm = parseInt(dnMatch[1], 10);
    return SPOOL_DN_TO_INCHES[mm] ?? (Number.isFinite(mm) ? mm / 25.4 : null);
  }
  const norm = spoolNormalizeDiameter(str).replace(',', '.');
  const mixedFrac = norm.match(/^(\d+)[\s.\-]+(\d+)\s*\/\s*(\d+)"?$/);
  if (mixedFrac) {
    const whole = Number(mixedFrac[1]);
    const num = Number(mixedFrac[2]);
    const den = Number(mixedFrac[3]);
    return den > 0 ? whole + (num / den) : null;
  }
  const simpleFrac = norm.match(/^(\d+)\s*\/\s*(\d+)"?$/);
  if (simpleFrac) {
    const num = Number(simpleFrac[1]);
    const den = Number(simpleFrac[2]);
    return den > 0 ? (num / den) : null;
  }
  const m = norm.match(/^(\d+(?:\.\d+)?)"?$/);
  if (!m) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) ? val : null;
}

// Regras fixas da obra por setor e diâmetro:
// - Corredor FW A / FW B (Fan Wall): 10" -> straight; abaixo de 10" (< 10") -> branch (derivação)
// - Corredor Gerador / SUPERCORE: 6" -> straight; abaixo de 6" (< 6") -> branch (derivação)
function spoolResolveForcedTypeBySectorDiameter(rawArea, rawDiameter) {
  const sec = normalizeSector(rawArea);
  const diam = spoolDiameterInches(rawDiameter);
  if (diam === null) return '';
  if (sec === 'fw-a' || sec === 'fw-b') {
    if (Math.abs(diam - 10) < 0.05) return 'straight';
    if (diam < 9.95) return 'branch';
  }
  if (sec === 'gerador' || sec === 'supercore') {
    if (Math.abs(diam - 6) < 0.05) return 'straight';
    if (diam < 5.95) return 'branch';
  }
  return '';
}

function spoolShouldForceStraightBySectorDiameter(rawArea, rawDiameter) {
  return spoolResolveForcedTypeBySectorDiameter(rawArea, rawDiameter) === 'straight';
}

function spoolShouldForceBranchBySectorDiameter(rawArea, rawDiameter) {
  return spoolResolveForcedTypeBySectorDiameter(rawArea, rawDiameter) === 'branch';
}
window.spoolDiameterInches = spoolDiameterInches;
window.spoolResolveForcedTypeBySectorDiameter = spoolResolveForcedTypeBySectorDiameter;
window.spoolShouldForceStraightBySectorDiameter = spoolShouldForceStraightBySectorDiameter;
window.spoolShouldForceBranchBySectorDiameter = spoolShouldForceBranchBySectorDiameter;

// Comprimento fisico do spool, sempre armazenado em metros como numero.
// Aceita tanto o formato brasileiro (5,418) quanto valores numericos do Excel.
function spoolParseLengthMeters(rawLength) {
  if (rawLength === null || rawLength === undefined || rawLength === '') return null;
  if (typeof rawLength === 'number') return Number.isFinite(rawLength) && rawLength >= 0 ? rawLength : null;

  let value = String(rawLength).trim().replace(/\s*(?:m|metro|metros)\s*$/i, '').replace(/\s+/g, '');
  if (!value) return null;
  if (value.includes(',') && value.includes('.')) {
    value = value.lastIndexOf(',') > value.lastIndexOf('.')
      ? value.replace(/\./g, '').replace(',', '.')
      : value.replace(/,/g, '');
  } else if (value.includes(',')) {
    value = value.replace(',', '.');
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function spoolLengthMeters(spool) {
  return spoolParseLengthMeters(spool?.lengthMeters ?? spool?.length ?? spool?.comprimento);
}

function spoolSumLength(items) {
  return (Array.isArray(items) ? items : []).reduce((total, item) => total + (spoolLengthMeters(item) || 0), 0);
}

function spoolKnownLengthCount(items) {
  return (Array.isArray(items) ? items : []).filter(item => spoolLengthMeters(item) !== null).length;
}

function formatSpoolMeters(value, emptyValue = '—') {
  const parsed = spoolParseLengthMeters(value);
  if (parsed === null) return emptyValue;
  return `${parsed.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 3 })} m`;
}

function spoolLengthText(spool, prefix = 'Comprimento: ') {
  const length = spoolLengthMeters(spool);
  return length === null ? '' : `${prefix}${formatSpoolMeters(length)}`;
}

// Ordem universal oficial dos setores da obra (usada nos filtros, mapa visual e planilhas)
const SPOOL_SECTOR_ORDER = [
  'gerador',
  'supercore',
  'fw-a',
  'fw-b',
  'corredor-pdu',
  'rmus',
  'eletricas',
  'cag',
  'cobertura'
];

// Normalização universal de setores (reconhece variações de planilha, pranchas e cadernos)
function normalizeSector(rawSec) {
  if (!rawSec) return '';
  const s = String(rawSec).toLowerCase().trim();
  if (!s) return '';
  if (SPOOL_SECTORS[s]) return s;
  if (/super\s*core|\bfw[\s._-]*scnr\b|\bscnr\b/.test(s)) return 'supercore';
  if (/corredor\s*ger\.?|gerador|0201-1\.0|0211-1\.0|0803-1\.0/.test(s)) return 'gerador';
  if (/fan\s*wall.*(?:0?\d)?a\b|\bfw[\s_-]*a\b|11\s*-\s*fan\s*wall\s*0?4a|1151\s*-\s*fanwall/.test(s)) return 'fw-a';
  if (/fan\s*wall.*(?:0?\d)?b\b|\bfw[\s_-]*b\b|12\s*-\s*fan\s*wall\s*0?4b|1152\s*-\s*fanwall|corridor\s*side\s*b/.test(s)) return 'fw-b';
  if (/\bpdu\b/.test(s)) return 'corredor-pdu';
  if (/\brmu\b|trafo/.test(s)) return 'rmus';
  if (/el[eé]tric|\bsle\b|mvsg|\bidf\b|riser|\bsub[\s._-]*[0-9z]/.test(s)) return 'eletricas';
  if (/\bcag\b|chiller|gelada|central.*[aá]gua|anel\s*principal|by\s*pass|shaft/.test(s)) return 'cag';
  if (/cobertura|3\.0\d/.test(s)) return 'cag';
  const hasAag = /\b(?:cws|aag)\b/.test(s);
  const hasRag = /\b(?:cwr|rag)\b/.test(s);
  if (hasAag && !hasRag) return 'fw-a';
  if (hasRag && !hasAag) return 'fw-b';
  if (/fan\s*wall|0212-1\.0|0804-1\.0/.test(s)) return 'fw-a';
  return s;
}

// Setores Oficiais da Obra (Mapa universal compartilhado por Spools, Suportes e Projetos 2D/3D)
const SPOOL_SECTORS = {
  'gerador': { id: 'gerador', name: 'Corredor Gerador', icon: '⚙️', line: 'Tubulações & Resfriamento dos Geradores' },
  'supercore': { id: 'supercore', name: 'SUPERCORE', icon: '⚡', line: 'Barramento Principal & Prumadas' },
  'fw-a': { id: 'fw-a', name: 'Corredor FW A', icon: '🏢', line: 'Alimentação AAG (Água Gelada CWS)' },
  'fw-b': { id: 'fw-b', name: 'Corredor FW B', icon: '🏢', line: 'Retorno RAG (Água Gelada CWR)' },
  'corredor-pdu': { id: 'corredor-pdu', name: 'Corredor PDU', icon: '⚡', line: 'Corredor de Distribuição Elétrica (PDU)' },
  'rmus': { id: 'rmus', name: 'Salas RMUs', icon: '🔌', line: 'Distribuição Elétrica & Refrigeração' },
  'eletricas': { id: 'eletricas', name: 'Salas Elétricas', icon: '💡', line: 'Alimentação & Infra Elétrica' },
  'cag': { id: 'cag', name: 'CAG', icon: '❄️', line: 'Central de Água Gelada (Chillers & Bombas)' },
  'cobertura': { id: 'cobertura', name: 'Cobertura', icon: '🏗️', line: 'Cobertura — Tubulações & Suportes Superiores' }
};

function spoolIsRawPranchaSectorLabel(label) {
  const txt = String(label || '').trim();
  if (!txt) return false;
  return /^(?:t[eé]rreo|cobertura)\s*[·—-]/i.test(txt)
    || /corredor\s*ger\.?\s*(?:\||rmu)|fan\s*walls?\s*\d|planta\s+executiva|fechamentos\s+t[íi]picos|cortes\s+l\d|anel\s+principal\s*\+|by\s*pass\s*\d|projeto\s+hidr[aá]ulico|caderno\s+de\s+|prancha\s+de\s+|enviado\s+pelo\s+usu/i.test(txt);
}

function spoolSanitizeSubArea(rawSubArea) {
  const txt = String(rawSubArea || '').trim();
  if (!txt) return '';
  if (spoolIsRawPranchaSectorLabel(txt) || spoolIsPlaceholderSector(txt)) return '';
  return txt;
}

function spoolResolveCanonicalSector(rawArea, rawSectorName = '') {
  const rawName = String(rawSectorName || '').trim();
  const rawId = String(rawArea || '').trim();
  // Se o nome gravado veio de título de prancha (ex: "Térreo · Corredor Ger. RMU SLE + Fan Walls 07–12"),
  // reclassifica a partir dele para corrigir eventuais mapeamentos antigos (ex: "rmus" em vez de "gerador").
  const candidate = spoolIsRawPranchaSectorLabel(rawName)
    ? normalizeSector(rawName)
    : (normalizeSector(rawId) || normalizeSector(rawName));
  const canonicalId = candidate === 'cobertura' ? 'cag' : candidate;
  const official = SPOOL_SECTORS[canonicalId];
  if (official) {
    return { id: official.id, name: official.name, icon: official.icon, line: official.line, isOfficial: true };
  }
  const fallbackId = candidate || rawId;
  const fallbackName = (!spoolIsRawPranchaSectorLabel(rawName) && rawName) ? rawName : fallbackId;
  return { id: fallbackId, name: fallbackName, icon: '📍', line: 'Setor informado na planilha', isOfficial: false };
}

// Retorna sempre o nome limpo/universal do setor (nunca deixa título de prancha sobrescrever setor oficial).
function spoolSectorDisplayName(spool) {
  if (!spool) return '';
  return spoolResolveCanonicalSector(spool.area, spool.sectorName).name;
}

function spoolIsPlaceholderSector(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return true;
  return /^(?:enviado\s+pelo\s+usu[áa]rio|projeto\s+de\s+suportes?|prancha\s+de\s+suportes?|caderno\s+de\s+suportes?|projeto\s+hidr[áa]ulico|sem\s+setor|t[eé]rreo|planta\s+executiva.*)$/.test(s);
}

function spoolGetAvailableSectors(items = spoolDb) {
  const sectorsById = new Map();

  (Array.isArray(items) ? items : []).forEach(spool => {
    const resolved = spoolResolveCanonicalSector(spool?.area, spool?.sectorName);
    if (!resolved.id) return;
    if (!resolved.isOfficial && (spoolIsPlaceholderSector(resolved.id) || spoolIsPlaceholderSector(resolved.name))) return;

    if (sectorsById.has(resolved.id)) return;
    sectorsById.set(resolved.id, {
      id: resolved.id,
      name: resolved.name,
      icon: resolved.icon,
      line: resolved.line
    });
  });

  return Array.from(sectorsById.values()).sort((a, b) => {
    const idxA = SPOOL_SECTOR_ORDER.indexOf(a.id);
    const idxB = SPOOL_SECTOR_ORDER.indexOf(b.id);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

function spoolGetSectorMeta(sectorId, items = spoolDb) {
  if (sectorId === 'all') {
    return { id: 'all', name: 'Todos os Setores da Obra', icon: '🌐' };
  }
  const normalizedId = normalizeSector(sectorId);
  if (SPOOL_SECTORS[normalizedId]) {
    return SPOOL_SECTORS[normalizedId];
  }
  return spoolGetAvailableSectors(items).find(sector => sector.id === normalizedId || sector.id === sectorId)
    || { id: normalizedId || sectorId, name: sectorId || 'Setor', icon: '📍' };
}

// Árvore Hierárquica de Áreas e Subtipos (Preparada para os ramos e sub-áreas da obra)
const SPOOL_AREA_TREE = {
  'cag': {
    id: 'cag',
    name: 'CAG (Central de Água Gelada)',
    icon: '❄️',
    subAreas: [
      { id: 'anel-principal', name: 'Anel Principal' },
      { id: 'anel-supercore', name: 'Anel Supercore' },
      { id: 'cag-norte-shafts', name: 'CAG Norte / Shafts Norte' },
      { id: 'cag-sul-shafts', name: 'CAG Sul / Shafts Sul' },
      { id: 'chillers', name: 'Chillers' },
      { id: 'bombas-primarias', name: 'Bombas Primárias (CWP/PCH)' },
      { id: 'bombas-secundarias', name: 'Bombas Secundárias (SCH)' },
      { id: 'torres', name: 'Torres de Resfriamento' },
      { id: 'barramento-cag', name: 'Barramento / Coletor CAG' },
      { id: 'geral-cag', name: 'Geral CAG' }
    ]
  },
  'supercore': {
    id: 'supercore',
    name: 'SUPERCORE',
    icon: '⚡',
    subAreas: []
  },
  'fw-a': {
    id: 'fw-a',
    name: 'Corredor FW A',
    icon: '🏢',
    subAreas: []
  },
  'fw-b': {
    id: 'fw-b',
    name: 'Corredor FW B',
    icon: '🏢',
    subAreas: []
  },
  'gerador': {
    id: 'gerador',
    name: 'Corredor Gerador',
    icon: '⚙️',
    subAreas: [
      { id: 'arrefecimento', name: 'Arrefecimento Geradores' },
      { id: 'combustivel', name: 'Combustível / Diesel' }
    ]
  },
  'eletricas': {
    id: 'eletricas',
    name: 'Salas Elétricas',
    icon: '💡',
    subAreas: [
      { id: 'infra-eletrica', name: 'Infraestrutura HVAC' }
    ]
  },
  'rmus': {
    id: 'rmus',
    name: 'Salas RMUs',
    icon: '🔌',
    subAreas: [
      { id: 'infra-rmus', name: 'Infraestrutura RMUs' }
    ]
  }
};

function spoolTextKey(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Mantém uma única representação para a sequência física do spool.
// Assim, "2/4", "2 de 4" e "parte 2 de 4" identificam a mesma peça,
// enquanto 1 de 4, 2 de 4 etc. continuam sendo registros distintos.
function spoolNormalizePart(value) {
  const raw = String(value || '').trim().replace(/\s+/g, ' ');
  if (!raw) return '';

  const fraction = raw.match(/^(?:parte\s*)?(\d+)\s*(?:de|\/)\s*(\d+)$/i);
  if (fraction) {
    return `${parseInt(fraction[1], 10)} de ${parseInt(fraction[2], 10)}`;
  }

  const numberedPart = raw.match(/^(parte|sub)\s*(\d+)$/i);
  if (numberedPart) {
    return `${numberedPart[1].toLowerCase()} ${parseInt(numberedPart[2], 10)}`;
  }

  return raw;
}

// As planilhas antigas guardavam o circuito apenas nas observações
// (ex.: "Conjunto 1 - Alimentação (C1A9)"). Recuperar esse dado evita
// confundir duas ocorrências legítimas da mesma TAG e da mesma sequência.
function spoolResolveCircuit(spool) {
  const explicit = String(spool?.circuit || '').trim();
  if (explicit) return explicit.toUpperCase();

  const legacyText = `${spool?.notes || ''} ${spool?.id || ''}`;
  const match = legacyText.match(/\bC\d+[A-Z]\d+\b/i);
  return match ? match[0].toUpperCase() : '';
}

function spoolExtractNumericTag(rawNumber) {
  const clean = String(rawNumber || '')
    .trim()
    .replace(/-CH-[A-Z0-9]+(?:[-.][A-Z0-9]+)*$/i, '')
    .replace(/\s*#\d+$/, '')
    .trim();
  const m = clean.match(/^(?:SP[-_]?|S[-_]?)?0*(\d{3,4})(?:[-/][0-9A-Za-z]{1,2}|[A-Za-z])?$/i);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) ? n : null;
}

// Classificação automática de Subárea a partir das faixas oficiais de TAGs e cadernos do projeto
// (dispensa preenchimento manual em planilha).
function spoolIsRedundantSubArea(rawSubArea) {
  const txt = String(rawSubArea || '').trim();
  if (!txt) return false;
  return /^(?:linha\s*mestra\s*fw\s*[ab]|ramais?\s*fw\s*[ab]|prumadas?\s*principais?|barramento\s*super\s*core|alimentadores\s*fanwalls?)$/i.test(txt);
}

function spoolIsAnelSupercore(item) {
  if (!item || !item.number || spoolIsChillerRecord(item)) return false;
  const src = `${item.cadernoCode || ''} ${item.notes || ''} ${item.sectorName || ''} ${item.subArea || ''}`.toLowerCase();
  if (/0202-3\.0|0212-3\.0|anel\s*super\s*core/.test(src)) return true;
  if (normalizeDh(item.dh) === 'DH 04') {
    const num = spoolExtractNumericTag(item.number);
    if (num !== null && num >= 1100 && num <= 1199) return true;
  }
  return false;
}

function spoolInferAutoSubArea(item) {
  if (!item || !item.number) return '';
  if (spoolIsChillerRecord(item)) return spoolSanitizeSubArea(item.subArea);

  const dh = normalizeDh(item.dh);
  const sec = normalizeSector(item.area);
  const rawSub = spoolSanitizeSubArea(item.subArea);
  const currentSub = spoolIsRedundantSubArea(rawSub) ? '' : rawSub;
  const src = `${item.cadernoCode || ''} ${item.notes || ''} ${item.sectorName || ''}`.toLowerCase();
  const num = spoolExtractNumericTag(item.number);

  // 1) Identificação direta pelo código da prancha/caderno (funciona em qualquer DH)
  if (spoolIsAnelSupercore(item)) {
    return 'Anel Supercore';
  }
  if (/0201-3\.0|0211-3\.0|anel\s*principal|by\s*pass/i.test(src) && sec === 'cag') {
    return 'Anel Principal';
  }
  if (/0203-3\.0|0213-3\.0|shafts?\s*norte|cag\s*norte/i.test(src) && sec === 'cag') {
    return 'CAG Norte / Shafts Norte';
  }
  if (/0204-3\.0|0214-3\.0|shafts?\s*sul|cag\s*sul/i.test(src) && sec === 'cag') {
    return 'CAG Sul / Shafts Sul';
  }
  if (sec === 'supercore' || sec === 'fw-a' || sec === 'fw-b') {
    return '';
  }

  // 2) Faixas oficiais do DH 04 (manifest.json)
  if (dh === 'DH 04' && num !== null) {
    const isGenericCagSub = !currentSub || /^(?:geral\s*cag|barramento\s*\/\s*coletor\s*cag|anel\s*principal|cobertura)$/i.test(currentSub);
    if (num >= 1200 && num <= 1308 && sec === 'cag' && isGenericCagSub) {
      return 'Anel Principal';
    }
    if (num >= 1400 && num <= 1447 && sec === 'cag' && isGenericCagSub) {
      return 'CAG Norte / Shafts Norte';
    }
    if (num >= 1500 && num <= 1599 && sec === 'cag' && isGenericCagSub) {
      return 'CAG Sul / Shafts Sul';
    }
  }

  return currentSub;
}
window.spoolInferAutoSubArea = spoolInferAutoSubArea;

function spoolCanonicalSubArea(value, sectorId = '') {
  const cleanValue = spoolSanitizeSubArea(value);
  const valueKey = spoolTextKey(cleanValue);
  if (!valueKey) return '';

  const trees = sectorId && SPOOL_AREA_TREE[sectorId]
    ? [SPOOL_AREA_TREE[sectorId]]
    : Object.values(SPOOL_AREA_TREE);

  for (const tree of trees) {
    const match = (tree.subAreas || []).find(sub => {
      const idKey = spoolTextKey(sub.id);
      const nameKey = spoolTextKey(sub.name);
      return valueKey === idKey || valueKey === nameKey;
    });
    if (match) return match.id;
  }

  return valueKey;
}

// Assim como os setores, as subáreas visíveis nos filtros são obtidas
// exclusivamente dos registros carregados da planilha.
function spoolGetAvailableSubAreas(items = spoolDb, sectorId = 'all') {
  const subAreasById = new Map();

  (Array.isArray(items) ? items : []).forEach(spool => {
    if (sectorId !== 'all' && spool?.area !== sectorId) return;

    const name = spoolSanitizeSubArea(spool?.subArea);
    if (!name) return;

    const id = spoolCanonicalSubArea(name, spool.area);
    if (!id || subAreasById.has(id)) return;

    subAreasById.set(id, {
      id,
      name,
      sectorId: String(spool.area || '').trim()
    });
  });

  return Array.from(subAreasById.values());
}

function spoolSubAreaDisplayName(subAreaId, items = spoolDb, sectorId = 'all') {
  if (!subAreaId || subAreaId === 'all') return 'Todas as Subáreas';
  const targetId = spoolCanonicalSubArea(subAreaId, sectorId);
  return spoolGetAvailableSubAreas(items, sectorId).find(sub => sub.id === targetId)?.name || subAreaId;
}

function spoolDisplayNumber(spool) {
  if (!spool) return '';
  return `${spool.number || ''}${spool.part ? ` (${spool.part})` : ''}`;
}

function spoolBuildStableId(spool) {
  const parts = [
    'spool',
    normalizeDh(spool.dh),
    normalizeSector(spool.area),
    spool.number,
    spoolNormalizePart(spool.part || spool.seq || ''),
    spoolResolveCircuit(spool),
    spoolCanonicalSubArea(spool.subArea, normalizeSector(spool.area))
  ].map(spoolTextKey).filter(Boolean);
  return parts.join('-');
}

function spoolRecordKey(item) {
  if (!item) return '';
  const normSec = normalizeSector(item.area);
  const part = spoolNormalizePart(item.part || item.seq || '');
  const sub = part ? '' : spoolCanonicalSubArea(item.subArea, normSec);
  return [
    normalizeDh(item.dh),
    normSec,
    item.number,
    part,
    spoolResolveCircuit(item),
    sub
  ].map(spoolTextKey).join('|');
}

function spoolRecordTimestamp(item) {
  if (!item) return 0;
  return Math.max(
    Date.parse(item.updatedAt || '') || 0,
    Date.parse(item.returnedAt || '') || 0,
    Date.parse(item.rejectedAt || '') || 0,
    Date.parse(item.installedAt || '') || 0,
    Date.parse(item.receivedAt || '') || 0,
    Date.parse(item.createdAt || '') || 0
  );
}

function spoolComparableRecord(item) {
  if (!item) return '';
  const copy = { ...item };
  delete copy.updatedAt;
  return JSON.stringify(copy);
}

// O registro completo de spools passa de 3 MB. Em celulares, depender apenas
// desse upload fazia uma marcacao ficar somente no aparelho quando o app era
// fechado ou a conexao oscilava. Cada alteracao operacional tambem e enviada
// em uma linha pequena e independente no app_metadata.
function spoolOperationalFingerprint(item) {
  const fields = [
    'lengthMeters',
    'status',
    'receivedDate', 'receivedAt', 'receivedBy', 'receivedLocation', 'receivedPool',
    'installedDate', 'installedAt', 'installedBy',
    'rejectedDate', 'rejectedAt', 'rejectedBy', 'rejectedReason',
    'returnedDate', 'returnedAt', 'returnedBy', 'returnedReason'
  ];
  return JSON.stringify(fields.map(field => item?.[field] || ''));
}

function spoolSmallHash(value) {
  let hash = 2166136261;
  const text = String(value || '');
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function spoolItemSyncKey(item) {
  const recordKey = spoolRecordKey(item);
  const readableNumber = spoolTextKey(item?.number).slice(0, 28) || 'item';
  return `${SPOOL_ITEM_SYNC_PREFIX}${spoolSmallHash(recordKey)}.${readableNumber}`;
}

function spoolLoadPendingItemEvents() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SPOOL_ITEM_SYNC_QUEUE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter(entry => entry?.key && entry?.value?.record) : [];
  } catch (error) {
    return [];
  }
}

function spoolStorePendingItemEvents() {
  try {
    localStorage.setItem(SPOOL_ITEM_SYNC_QUEUE_KEY, JSON.stringify(spoolPendingItemEvents));
    window.ObraflowOfflineSync?.refresh?.();
  } catch (error) {
    console.warn('Nao foi possivel guardar a fila rapida de spools:', error);
  }
}

function spoolPendingSyncCount() {
  if (spoolPendingItemEvents.length) return spoolPendingItemEvents.length;
  return spoolHasPendingSync() ? 1 : 0;
}

function spoolQueueItemRecords(records) {
  const byKey = new Map(spoolPendingItemEvents.map(entry => [entry.key, entry]));
  (Array.isArray(records) ? records : []).forEach(record => {
    if (!record?.number) return;
    const key = spoolItemSyncKey(record);
    byKey.set(key, {
      key,
      value: {
        record: JSON.parse(JSON.stringify(record)),
        recordedAt: record.updatedAt || new Date().toISOString(),
        recordedBy: window.currentUser?.name || 'Operador'
      }
    });
  });
  spoolPendingItemEvents = Array.from(byKey.values());
  spoolStorePendingItemEvents();
}

function spoolQueueChangedOperationalRecords(previousItems, currentItems) {
  const previousByKey = new Map((Array.isArray(previousItems) ? previousItems : []).map(item => [spoolRecordKey(item), item]));
  const changed = (Array.isArray(currentItems) ? currentItems : []).filter(item => {
    const previous = previousByKey.get(spoolRecordKey(item));
    return previous
      ? spoolOperationalFingerprint(previous) !== spoolOperationalFingerprint(item)
      : Boolean(item.status && item.status !== 'not-started');
  });
  if (changed.length) spoolQueueItemRecords(changed);
  return changed.length;
}

function spoolQueueNewerItemRecords(localItems, remoteItems) {
  const remoteByKey = new Map((Array.isArray(remoteItems) ? remoteItems : []).map(item => [spoolRecordKey(item), item]));
  const newer = (Array.isArray(localItems) ? localItems : []).filter(item => {
    const remote = remoteByKey.get(spoolRecordKey(item));
    return remote && spoolRecordTimestamp(item) > spoolRecordTimestamp(remote)
      && spoolOperationalFingerprint(item) !== spoolOperationalFingerprint(remote);
  });
  if (newer.length) spoolQueueItemRecords(newer);
  return newer.length;
}

async function spoolFlushPendingItemEvents() {
  if (!spoolPendingItemEvents.length) return true;
  if (navigator.onLine === false || typeof supabaseRestRequest !== 'function') return false;

  const batch = spoolPendingItemEvents.slice(0, 250);
  const sentVersions = new Map(batch.map(entry => [entry.key, entry.value?.recordedAt || '']));
  try {
    await supabaseRestRequest('app_metadata?on_conflict=key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify(batch),
      queueOffline: false,
      timeoutMs: 20000
    });
    spoolPendingItemEvents = spoolPendingItemEvents.filter(entry => {
      if (!sentVersions.has(entry.key)) return true;
      return (entry.value?.recordedAt || '') !== sentVersions.get(entry.key);
    });
    spoolStorePendingItemEvents();
    if (spoolPendingItemEvents.length) return spoolFlushPendingItemEvents();
    return true;
  } catch (error) {
    console.warn('Falha no envio rapido dos apontamentos de spools:', error);
    return false;
  }
}

async function spoolFetchRemoteItemRecords() {
  if (typeof supabaseRestRequest !== 'function') return [];
  const records = [];
  const pageSize = 1000;
  for (let offset = 0; offset < 10000; offset += pageSize) {
    const rows = await supabaseRestRequest(
      `app_metadata?key=like.${SPOOL_ITEM_SYNC_PREFIX}%25&select=value&limit=${pageSize}&offset=${offset}`,
      { flushPending: false, timeoutMs: 30000 }
    );
    const page = Array.isArray(rows) ? rows : [];
    page.forEach(row => {
      if (row?.value?.record?.number) records.push(row.value.record);
    });
    if (page.length < pageSize) break;
  }
  return records;
}

// Em celulares, trocar de aplicativo pode suspender o JavaScript antes do
// debounce do snapshot completo. A fila pequena ja esta persistida; aqui damos
// a ela uma chance imediata de envio antes de a pagina ser congelada.
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && spoolPendingItemEvents.length) {
      spoolFlushPendingItemEvents().catch(() => false);
    }
  });
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('online', () => {
    if (spoolPendingItemEvents.length) spoolScheduleRemoteSync(0);
  });
}

function spoolReadStoredList(storeKey) {
  try {
    const parsed = JSON.parse(localStorage.getItem(storeKey) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function spoolStampChangedRecords(items, previous = spoolReadStoredList(SPOOL_STORE_KEY)) {
  const previousByKey = new Map(previous.map(item => [spoolRecordKey(item), item]));
  const now = new Date().toISOString();
  return (Array.isArray(items) ? items : []).map(item => {
    const oldItem = previousByKey.get(spoolRecordKey(item));
    if (!oldItem || spoolComparableRecord(oldItem) !== spoolComparableRecord(item)) {
      item.updatedAt = now;
    }
    return item;
  });
}

function spoolLoadDeletedState() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SPOOL_DELETED_STORE_KEY) || '{}');
    return {
      spools: Array.isArray(parsed.spools) ? parsed.spools : [],
      supports: Array.isArray(parsed.supports) ? parsed.supports : [],
      isometrics: Array.isArray(parsed.isometrics) ? parsed.isometrics : []
    };
  } catch (error) {
    return { spools: [], supports: [], isometrics: [] };
  }
}

function spoolMergeTombstones(localTombstones, remoteTombstones) {
  const map = new Map();
  [...(Array.isArray(remoteTombstones) ? remoteTombstones : []), ...(Array.isArray(localTombstones) ? localTombstones : [])]
    .forEach(entry => {
      if (!entry?.key || !entry?.deletedAt) return;
      const current = map.get(entry.key);
      const entryTime = Date.parse(entry.deletedAt) || 0;
      const currentTime = Date.parse(current?.deletedAt || '') || 0;
      if (!current || entryTime > currentTime || (entryTime === currentTime && entry.record && !current.record)) {
        map.set(entry.key, entry);
      }
    });
  return Array.from(map.values());
}

function spoolTrackDeletedRecords(group, previousItems, currentItems) {
  const currentKeys = new Set((Array.isArray(currentItems) ? currentItems : []).map(spoolRecordKey));
  const tombstoneMap = new Map((spoolDeletedState[group] || []).map(entry => [entry.key, entry]));
  const deletedAt = new Date().toISOString();
  (Array.isArray(previousItems) ? previousItems : []).forEach(item => {
    const key = spoolRecordKey(item);
    if (key && !currentKeys.has(key)) tombstoneMap.set(key, { key, deletedAt, record: { ...item } });
  });
  // Um cadastro explícito com a mesma chave reativa o item.
  currentKeys.forEach(key => tombstoneMap.delete(key));
  spoolDeletedState[group] = Array.from(tombstoneMap.values());
  try { localStorage.setItem(SPOOL_DELETED_STORE_KEY, JSON.stringify(spoolDeletedState)); } catch (error) { }
}

function spoolStoreRecoveryBackup(items, reason = 'alteracao-em-massa') {
  if (!Array.isArray(items) || !items.length) return null;
  const snapshot = {
    id: `backup-${Date.now()}`,
    createdAt: new Date().toISOString(),
    reason,
    count: items.length,
    spools: items.map(item => ({ ...item }))
  };
  try {
    const stored = JSON.parse(localStorage.getItem(SPOOL_BACKUP_STORE_KEY) || '[]');
    const backups = Array.isArray(stored) ? stored : [];
    localStorage.setItem(SPOOL_BACKUP_STORE_KEY, JSON.stringify([snapshot, ...backups].slice(0, 3)));
  } catch (error) {
    console.warn('Não foi possível salvar o backup local dos spools:', error);
  }
  return snapshot;
}

function spoolMergeRecoverySnapshots(remoteSnapshots, localSnapshot) {
  const snapshots = [
    ...(localSnapshot ? [localSnapshot] : []),
    ...(Array.isArray(remoteSnapshots) ? remoteSnapshots : [])
  ];
  const seen = new Set();
  return snapshots.filter(snapshot => {
    const key = String(snapshot?.id || snapshot?.createdAt || '');
    if (!key || seen.has(key) || !Array.isArray(snapshot?.spools)) return false;
    seen.add(key);
    return true;
  }).slice(0, 3);
}

function spoolApplyTombstones(items, tombstones) {
  const deletedByKey = new Map((Array.isArray(tombstones) ? tombstones : []).map(entry => [entry.key, Date.parse(entry.deletedAt) || 0]));
  return (Array.isArray(items) ? items : []).filter(item => {
    const deletedAt = deletedByKey.get(spoolRecordKey(item));
    return !deletedAt || spoolRecordTimestamp(item) > deletedAt;
  });
}

function spoolMarkSyncPending() {
  spoolDataRevision += 1;
  try {
    localStorage.setItem(SPOOL_SYNC_STATE_KEY, JSON.stringify({ pending: true, updatedAt: new Date().toISOString() }));
  } catch (error) { }
  spoolUpdateSyncIndicator(false);
  window.ObraflowOfflineSync?.refresh?.();
  return spoolDataRevision;
}

function spoolHasPendingSync() {
  try {
    return JSON.parse(localStorage.getItem(SPOOL_SYNC_STATE_KEY) || '{}')?.pending === true;
  } catch (error) {
    return false;
  }
}

function spoolClearPendingSync() {
  try {
    localStorage.setItem(SPOOL_SYNC_STATE_KEY, JSON.stringify({ pending: false, syncedAt: new Date().toISOString() }));
  } catch (error) { }
  window.ObraflowOfflineSync?.refresh?.();
}

async function spoolForceSyncNow() {
  const button = document.getElementById('spoolForceSyncButton');
  if (button) {
    button.disabled = true;
    button.textContent = '⏳ Atualizando...';
  }
  const updated = await syncSpoolsFromSupabase({ force: true });
  if (window.ProjetosVistas && typeof window.ProjetosVistas.syncMarkups === 'function') {
    await window.ProjetosVistas.syncMarkups().catch(() => false);
  }
  if (updated) {
    renderSpools();
    toast('✅ Spools e suportes atualizados do servidor.');
  } else {
    toast('Não foi possível atualizar agora. Os dados locais foram preservados.', true);
    if (button) {
      button.disabled = false;
      button.textContent = '🔄 Atualizar agora';
    }
  }
}

function spoolMergeWinningRecord(loser, winner) {
  const merged = {
    ...(loser || {}),
    ...(winner || {}),
    subArea: (winner && winner.subArea) || (loser && loser.subArea) || ''
  };
  const st = merged.status || 'not-started';
  if (st !== 'installed') {
    merged.installedDate = '';
    merged.installedAt = '';
    merged.installedBy = '';
  }
  if (st === 'not-started') {
    merged.receivedDate = '';
    merged.receivedAt = '';
    merged.receivedBy = '';
    merged.receivedLocation = '';
    merged.receivedPool = false;
  }
  if (st !== 'rejected') {
    merged.rejectedDate = '';
    merged.rejectedAt = '';
    merged.rejectedBy = '';
    merged.rejectedReason = '';
  }
  if (st !== 'returned') {
    merged.returnedDate = '';
    merged.returnedAt = '';
    merged.returnedBy = '';
    merged.returnedReason = '';
  }
  return merged;
}

function spoolMergeRecordCollections(localItems, remoteItems, { includeLocalOnly = true, kind = '', deletedRecords = [] } = {}) {
  const map = new Map();
  const statusRank = { installed: 5, received: 4, rejected: 3, returned: 2, 'not-started': 1 };
  const putSafe = (normalized) => {
    const key = spoolRecordKey(normalized);
    const prev = map.get(key);
    if (!prev) {
      map.set(key, normalized);
      return;
    }
    const prevHasStatus = Boolean(prev.status && prev.status !== 'not-started');
    const nextHasStatus = Boolean(normalized.status && normalized.status !== 'not-started');
    if (prevHasStatus && !nextHasStatus && !normalized.statusResetAt) return;
    if (nextHasStatus && !prevHasStatus && !prev.statusResetAt) {
      map.set(key, spoolMergeWinningRecord(prev, normalized));
      return;
    }
    const prevTs = spoolRecordTimestamp(prev);
    const nextTs = spoolRecordTimestamp(normalized);
    if (nextTs > prevTs || (nextTs === prevTs && (statusRank[normalized.status] || 0) > (statusRank[prev.status] || 0))) {
      map.set(key, spoolMergeWinningRecord(prev, normalized));
    }
  };
  (Array.isArray(remoteItems) ? remoteItems : []).forEach(item => {
    if (!item?.number) return;
    const normalized = {
      ...item,
      kind: kind || item.kind,
      area: normalizeSector(item.area || item.sectorName || ''),
      dh: normalizeDh(item.dh)
    };
    putSafe(normalized);
  });
  (Array.isArray(localItems) ? localItems : []).forEach(item => {
    if (!item?.number) return;
    const normalized = {
      ...item,
      kind: kind || item.kind,
      area: normalizeSector(item.area || item.sectorName || ''),
      dh: normalizeDh(item.dh)
    };
    const key = spoolRecordKey(normalized);
    const remoteItem = map.get(key);
    if (!remoteItem) {
      if (includeLocalOnly) map.set(key, normalized);
      return;
    }
    const remoteTs = spoolRecordTimestamp(remoteItem);
    const localTs = spoolRecordTimestamp(normalized);
    const remoteHasStatus = Boolean(remoteItem.status && remoteItem.status !== 'not-started');
    const localHasStatus = Boolean(normalized.status && normalized.status !== 'not-started');
    // Nunca deixa um registro "not-started" (de cadastro em lote/sync) sobrescrever um spool já marcado,
    // a menos que o usuário tenha clicado explicitamente em "Pendente" (statusResetAt).
    if (remoteHasStatus && !localHasStatus && !normalized.statusResetAt) {
      return;
    }
    if (localHasStatus && !remoteHasStatus && !remoteItem.statusResetAt) {
      map.set(key, spoolMergeWinningRecord(remoteItem, normalized));
      return;
    }
    if (localTs > remoteTs) {
      map.set(key, spoolMergeWinningRecord(remoteItem, normalized));
    }
  });
  return spoolApplyTombstones(
    kind === 'support' ? spoolDeduplicateSupports(Array.from(map.values())) : Array.from(map.values()),
    deletedRecords
  );
}

function spoolHasNewerLocalRecords(localItems, remoteItems) {
  const remoteByKey = new Map((Array.isArray(remoteItems) ? remoteItems : []).filter(item => item?.number).map(item => [spoolRecordKey(item), item]));
  return (Array.isArray(localItems) ? localItems : []).some(item => {
    if (!item?.number) return false;
    const remote = remoteByKey.get(spoolRecordKey(item));
    return remote && spoolRecordTimestamp(item) > spoolRecordTimestamp(remote);
  });
}

function spoolHasLocalOnlyRecords(localItems, remoteItems, deletedRecords = []) {
  const remoteKeys = new Set((Array.isArray(remoteItems) ? remoteItems : []).filter(item => item?.number).map(spoolRecordKey));
  const deletedKeys = new Set((Array.isArray(deletedRecords) ? deletedRecords : []).map(entry => entry?.key).filter(Boolean));
  return (Array.isArray(localItems) ? localItems : []).some(item => {
    const key = spoolRecordKey(item);
    return key && !remoteKeys.has(key) && !deletedKeys.has(key);
  });
}

function spoolLoadAuxiliary(kind) {
  const storeKey = kind === 'support' ? SPOOL_SUPPORT_STORE_KEY : SPOOL_ISO_STORE_KEY;
  try {
    const parsed = JSON.parse(localStorage.getItem(storeKey) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(item => item && item.number)
      .map(item => ({
        ...item,
        id: item.id || `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        kind,
        number: String(item.number || '').trim(),
        area: normalizeSector(item.area || item.sectorName || ''),
        dh: normalizeDh(item.dh),
        status: ['not-started', 'received', 'installed', 'rejected', 'returned'].includes(item.status) ? item.status : 'not-started',
        supportType: kind === 'support' && item.supportType === 'movable' ? 'movable' : (kind === 'support' ? 'fixed' : '')
      }));
  } catch (error) {
    console.warn(`Falha ao carregar ${kind === 'support' ? 'suportes' : 'isométricos'}:`, error);
    return [];
  }
}

function spoolSaveAuxiliary() {
  try {
    const previousSupports = spoolReadStoredList(SPOOL_SUPPORT_STORE_KEY);
    const previousIsometrics = spoolReadStoredList(SPOOL_ISO_STORE_KEY);
    spoolTrackDeletedRecords('supports', previousSupports, spoolSupportDb);
    spoolTrackDeletedRecords('isometrics', previousIsometrics, spoolIsoDb);
  } catch (error) {
    console.warn('Aviso ao rastrear exclusões de suportes:', error);
  }
  const writeLocal = () => {
    localStorage.setItem(SPOOL_SUPPORT_STORE_KEY, JSON.stringify(spoolSupportDb));
    localStorage.setItem(SPOOL_ISO_STORE_KEY, JSON.stringify(spoolIsoDb));
  };
  try {
    writeLocal();
  } catch (error) {
    // Se o localStorage estiver cheio (QuotaExceededError), libera caches/backups pesados e regrava!
    try {
      localStorage.removeItem(SPOOL_BACKUP_STORE_KEY);
      localStorage.removeItem('obraflow_spool_geom_cache_v1');
      localStorage.removeItem('obraflow_spool_geom_cache_v2');
      localStorage.removeItem(SPOOL_LOG_KEY);
      writeLocal();
    } catch (retryErr) {
      console.error('Erro ao salvar suportes/isométricos no localStorage:', retryErr);
    }
  }
  const navCount = document.getElementById('navSpoolCount');
  if (navCount) navCount.textContent = spoolDb.length + spoolSupportDb.length;
  spoolMarkSyncPending();
  spoolScheduleRemoteSync(150);
}

function spoolGetAllControlItems() {
  return [...spoolDb, ...spoolSupportDb];
}

// 34 Spools Oficiais do SUPERCORE DH 04 (Identificados a partir do esquema do tablet)
// 45 Spools Oficiais do Projeto (34 SUPERCORE DH 04 + 11 Corredor FW A DH 08)
const DEFAULT_OFFICIAL_SPOOLS = [
  {
    "id": "spool-DH08-fw-a-3900",
    "number": "3900",
    "dh": "DH 08",
    "area": "fw-a",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": ""
  },
  {
    "id": "spool-DH08-fw-a-3901",
    "number": "3901",
    "dh": "DH 08",
    "area": "fw-a",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": ""
  },
  {
    "id": "spool-DH08-fw-a-3902",
    "number": "3902",
    "dh": "DH 08",
    "area": "fw-a",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": ""
  },
  {
    "id": "spool-DH08-fw-a-3903",
    "number": "3903",
    "dh": "DH 08",
    "area": "fw-a",
    "type": "straight",
    "diameter": "10\"",
    "status": "installed",
    "installedDate": "2026-10-17",
    "installedAt": "2026-10-17T21:14:59.765Z",
    "installedBy": "Pedro Alves",
    "receivedDate": "2026-10-17",
    "receivedAt": "2026-10-17T21:14:58.068Z",
    "notes": ""
  },
  {
    "id": "spool-DH08-fw-a-3904",
    "number": "3904",
    "dh": "DH 08",
    "area": "fw-a",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": ""
  },
  {
    "id": "spool-DH08-fw-a-3905",
    "number": "3905",
    "dh": "DH 08",
    "area": "fw-a",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": ""
  },
  {
    "id": "spool-DH08-fw-a-3906",
    "number": "3906",
    "dh": "DH 08",
    "area": "fw-a",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": ""
  },
  {
    "id": "spool-DH08-fw-a-3907",
    "number": "3907",
    "dh": "DH 08",
    "area": "fw-a",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": ""
  },
  {
    "id": "spool-DH08-fw-a-3908",
    "number": "3908",
    "dh": "DH 08",
    "area": "fw-a",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": ""
  },
  {
    "id": "spool-DH08-fw-a-3909",
    "number": "3909",
    "dh": "DH 08",
    "area": "fw-a",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": ""
  },
  {
    "id": "spool-DH08-fw-a-3910",
    "number": "3910",
    "dh": "DH 08",
    "area": "fw-a",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": ""
  },
  {
    "id": "spool-DH04-supercore-C1A1-1873",
    "number": "1873",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "received",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "2026-10-17",
    "receivedAt": "2026-10-17T20:48:45.456Z",
    "notes": "Conjunto 1 - Alimentação (C1A1)",
    "circuit": "C1A1",
    "receivedBy": "Equipe SUPERCORE"
  },
  {
    "id": "spool-DH04-supercore-C1A2-1833",
    "number": "1833",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "received",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "2026-10-17",
    "receivedAt": "2026-10-17T20:48:47.672Z",
    "notes": "Conjunto 1 - Alimentação (C1A2)",
    "circuit": "C1A2",
    "receivedBy": "Equipe SUPERCORE"
  },
  {
    "id": "spool-DH04-supercore-C1A3-1831",
    "number": "1831",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "installed",
    "installedDate": "2026-10-17",
    "installedAt": "2026-10-17T21:07:51.284Z",
    "installedBy": "Pedro Alves",
    "receivedDate": "2026-10-17",
    "receivedAt": "2026-10-17T20:48:49.967Z",
    "notes": "Conjunto 1 - Alimentação (C1A3)",
    "circuit": "C1A3",
    "receivedBy": "Equipe SUPERCORE"
  },
  {
    "id": "spool-DH04-supercore-C1A4-1829",
    "number": "1829",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Alimentação (C1A4)",
    "circuit": "C1A4",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C1A5-1865",
    "number": "1865",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Alimentação (C1A5)",
    "circuit": "C1A5",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C1A6-1861",
    "number": "1861",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Alimentação (C1A6)",
    "circuit": "C1A6",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C1A7-1867",
    "number": "1867",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Alimentação (C1A7)",
    "circuit": "C1A7",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C1A8-1877",
    "number": "1877",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Alimentação (C1A8)",
    "circuit": "C1A8",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C1A9-1879",
    "number": "1879",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Alimentação (C1A9)",
    "circuit": "C1A9",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C1R1-1874",
    "number": "1874",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Retorno (C1R1)",
    "circuit": "C1R1",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C1R2-1832",
    "number": "1832",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Retorno (C1R2)",
    "circuit": "C1R2",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C1R3-1830",
    "number": "1830",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "installed",
    "installedDate": "2026-10-17",
    "installedAt": "2026-10-17T20:47:57.201Z",
    "installedBy": "Pedro Alves",
    "receivedDate": "2026-10-17",
    "receivedAt": "2026-10-17T20:47:55.388Z",
    "notes": "Conjunto 1 - Retorno (C1R3)",
    "circuit": "C1R3",
    "receivedBy": "Equipe SUPERCORE"
  },
  {
    "id": "spool-DH04-supercore-C1R4-1828",
    "number": "1828",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Retorno (C1R4)",
    "circuit": "C1R4",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C1R5-1863",
    "number": "1863",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Retorno (C1R5)",
    "circuit": "C1R5",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C1R6-1870",
    "number": "1870",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Retorno (C1R6)",
    "circuit": "C1R6",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C1R7-1868",
    "number": "1868",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Retorno (C1R7)",
    "circuit": "C1R7",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C1R8-1878",
    "number": "1878",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Retorno (C1R8)",
    "circuit": "C1R8",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C1R9-1879",
    "number": "1879",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Alimentação (C1A9)",
    "circuit": "C1R9",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2A1-1879",
    "number": "1879",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Alimentação (C1A9)",
    "circuit": "C2A1",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2A2-1876",
    "number": "1876",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 2 - Alimentação (C2A2)",
    "circuit": "C2A2",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2A3-1872",
    "number": "1872",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 2 - Alimentação (C2A3)",
    "circuit": "C2A3",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2A4-1871",
    "number": "1871",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 2 - Alimentação (C2A4)",
    "circuit": "C2A4",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2A5-1838",
    "number": "1838",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 2 - Alimentação (C2A5)",
    "circuit": "C2A5",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2A6-1836",
    "number": "1836",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 2 - Alimentação (C2A6)",
    "circuit": "C2A6",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2A7-1834",
    "number": "1834",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 2 - Alimentação (C2A7)",
    "circuit": "C2A7",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2A8-1869",
    "number": "1869",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 2 - Alimentação (C2A8)",
    "circuit": "C2A8",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2R1-1879",
    "number": "1879",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 1 - Alimentação (C1A9)",
    "circuit": "C2R1",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2R2-1875",
    "number": "1875",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 2 - Retorno (C2R2)",
    "circuit": "C2R2",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2R3-1864",
    "number": "1864",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 2 - Retorno (C2R3)",
    "circuit": "C2R3",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2R4-1862",
    "number": "1862",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 2 - Retorno (C2R4)",
    "circuit": "C2R4",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2R5-1839",
    "number": "1839",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 2 - Retorno (C2R5)",
    "circuit": "C2R5",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2R6-1837",
    "number": "1837",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 2 - Retorno (C2R6)",
    "circuit": "C2R6",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2R7-1835",
    "number": "1835",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 2 - Retorno (C2R7)",
    "circuit": "C2R7",
    "receivedBy": ""
  },
  {
    "id": "spool-DH04-supercore-C2R8-1866",
    "number": "1866",
    "dh": "DH 04",
    "area": "supercore",
    "type": "straight",
    "diameter": "10\"",
    "status": "not-started",
    "installedDate": "",
    "installedAt": "",
    "installedBy": "",
    "receivedDate": "",
    "receivedAt": "",
    "notes": "Conjunto 2 - Retorno (C2R8)",
    "circuit": "C2R8",
    "receivedBy": ""
  }
];
const SUPERCORE_DH04_INITIAL_SPOOLS = DEFAULT_OFFICIAL_SPOOLS.filter(s => s.area === 'supercore');

function spoolIsChillerRecord(item) {
  return Boolean(item && item.number && /-CH-[A-Z0-9]+(?:[-.][A-Z0-9]+)*$/i.test(String(item.number).trim()));
}

function spoolIsStaleValveChillerGarbage(item) {
  if (!item || !item.number) return false;
  const num = String(item.number).trim();
  // Remove válvulas (VBO/VEF/VBL/VRE/VGV/VGL/VRT/VMO/VPC/VPR/VAG/EV-...) que vieram de plantas executivas (DE-TUB) —
  // o controle operacional é apenas de Spools e Suportes, não de válvulas.
  if (/^(?:VBO|VEF|VBL|VRE|VGV|VGL|VRT|VMO|VPC|VPR|VAG|EV)-[A-Z0-9]+(?:[.-][A-Z0-9]+)+/i.test(num)) {
    return true;
  }
  return Boolean((!item.status || item.status === 'not-started')
    && /-CH-\d+\.\d+-\d+-0\d$/i.test(num));
}

const SPOOL_CHILLER_IDB_NAME = 'obraflow_chiller_spools_idb_v1';
let spoolChillersIdbReady = false;
let spoolChillersIdbPromise = null;
let spoolLastSavedSnapshot = [];
function spoolOpenChillerIdb() {
  return new Promise(resolve => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    try {
      const req = indexedDB.open(SPOOL_CHILLER_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('store')) db.createObjectStore('store');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (_) { resolve(null); }
  });
}

async function spoolSaveChillersToIdb(chillers) {
  try {
    const db = await spoolOpenChillerIdb();
    if (!db) return false;
    return await new Promise(resolve => {
      const tx = db.transaction('store', 'readwrite');
      tx.objectStore('store').put(spoolCompactForStorage(chillers), 'chillers');
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch (_) { return false; }
}

async function spoolLoadChillersFromIdb() {
  try {
    const db = await spoolOpenChillerIdb();
    if (!db) return [];
    return await new Promise(resolve => {
      const tx = db.transaction('store', 'readonly');
      const req = tx.objectStore('store').get('chillers');
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    });
  } catch (_) { return []; }
}

async function spoolSaveMainToIdb(mainList) {
  try {
    const db = await spoolOpenChillerIdb();
    if (!db) return false;
    return await new Promise(resolve => {
      const tx = db.transaction('store', 'readwrite');
      tx.objectStore('store').put(spoolCompactForStorage(mainList), 'main');
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch (_) { return false; }
}

async function spoolLoadMainFromIdb() {
  try {
    const db = await spoolOpenChillerIdb();
    if (!db) return [];
    return await new Promise(resolve => {
      const tx = db.transaction('store', 'readonly');
      const req = tx.objectStore('store').get('main');
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    });
  } catch (_) { return []; }
}

function spoolReadAllStoredSpools() {
  if (spoolLastSavedSnapshot.length > 0) return spoolLastSavedSnapshot;
  const main = spoolReadStoredList(SPOOL_STORE_KEY);
  const chillers = spoolReadStoredList(SPOOL_CHILLER_STORE_KEY);
  return chillers.length ? [...main, ...chillers] : main;
}

function spoolWriteLocalSplit(list, options = {}) {
  const all = (Array.isArray(list) ? list : []).filter(it => !spoolIsStaleValveChillerGarbage(it));
  const main = [];
  const chillers = [];
  for (const it of all) {
    if (spoolIsChillerRecord(it)) chillers.push(it);
    else main.push(it);
  }
  spoolLastSavedSnapshot = all.map(it => ({ ...it }));
  // Spools de Chillers ficam no IndexedDB (sem limite de 5MB do localStorage!) e removemos a cópia do localStorage para liberar espaço.
  // Nunca sobrescreve o IDB com lista vazia antes de terminar o carregamento inicial do próprio IDB.
  if (!options.skipChillerIdbWrite && (chillers.length > 0 || spoolChillersIdbReady)) {
    spoolSaveChillersToIdb(chillers);
  }
  if (!options.skipChillerIdbWrite && (main.length > 0 || spoolChillersIdbReady)) {
    spoolSaveMainToIdb(main);
  }
  try { localStorage.removeItem(SPOOL_CHILLER_STORE_KEY); } catch (_) { }
  const writeMain = () => {
    localStorage.setItem(SPOOL_STORE_KEY, JSON.stringify(spoolCompactForStorage(main)));
  };
  try {
    writeMain();
    return true;
  } catch (quotaErr) {
    try {
      localStorage.removeItem(SPOOL_BACKUP_STORE_KEY);
      localStorage.removeItem('obraflow_spool_geom_cache_v1');
      localStorage.removeItem('obraflow_spool_geom_cache_v2');
      localStorage.removeItem('obraflow_proj_caderno_geom_v1');
      localStorage.removeItem(SPOOL_LOG_KEY);
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('obraflow_proj_manifest_cache_') || k.startsWith('obraflow_proj_catalog_cache') || k.includes('_backup'))) {
          localStorage.removeItem(k);
        }
      }
      writeMain();
      return true;
    } catch (retryErr) {
      // Libera espaço no localStorage para outros módulos (ex.: Rádios), pois os spools já foram salvos no IndexedDB
      try { localStorage.removeItem(SPOOL_STORE_KEY); } catch (_) { }
      return true;
    }
  }
}

// Carregar Spools do LocalStorage com auto-cura e sanitização de DH e Setores
function spoolLoadAll() {
  let list = [];
  try {
    const combined = spoolReadAllStoredSpools();
    if (combined.length > 0) {
      list = combined.map(s => {
        s.dh = normalizeDh(s.dh);
        const rawAreaLower = String(s.area || '').trim().toLowerCase();
        const rawSectorName = String(s.sectorName || '').trim();
        const wasCoberturaOrAnel = rawAreaLower === 'cobertura' || /cobertura|anel\s*principal|3\.0\d|by\s*pass/.test(`${rawAreaLower} ${rawSectorName.toLowerCase()}`);
        const resolvedSector = spoolResolveCanonicalSector(s.area, rawSectorName);
        s.subArea = spoolSanitizeSubArea(s.subArea);
        if (wasCoberturaOrAnel && resolvedSector.id === 'cag' && !s.subArea) {
          s.subArea = 'Anel Principal';
        }
        s.area = resolvedSector.id;
        if (resolvedSector.isOfficial) {
          s.sectorName = resolvedSector.name;
        }
        s.number = String(s.number || '').trim();
        const normalizedLength = spoolLengthMeters(s);
        if (normalizedLength !== null) s.lengthMeters = normalizedLength;
        if (s.part || s.seq) s.part = spoolNormalizePart(s.part || s.seq);
        const inferredCircuit = spoolResolveCircuit(s);
        if (inferredCircuit) s.circuit = inferredCircuit;
        if (!s.status) s.status = 'not-started';
        if (!s.type) s.type = 'straight';
        if (s.type !== 'valve') {
          const forcedType = spoolResolveForcedTypeBySectorDiameter(s.area, s.diameter);
          if (forcedType) s.type = forcedType;
        }
        if (spoolIsAnelSupercore(s)) {
          s.area = 'cag';
          s.sectorName = 'CAG';
          s.subArea = 'Anel Supercore';
        }
        const autoSub = spoolInferAutoSubArea(s);
        if (spoolIsRedundantSubArea(s.subArea)) {
          s.subArea = autoSub || '';
        } else if (autoSub && autoSub !== s.subArea) {
          s.subArea = autoSub;
        }
        return s;
      });
    }
  } catch (e) {
    console.error('Erro ao ler spools:', e);
  }

  // Se a lista estiver vazia no primeiro carregamento, inicializa com os spools oficiais
  if (!list.length) {
    list = DEFAULT_OFFICIAL_SPOOLS.map(s => ({ ...s }));
  } else {
    list = spoolDeduplicateList(list);
  }
  // Garante ID único em cada spool para evitar colisão em spoolSetItemStatus / projetos-vistas
  const seenSpoolIds = new Set();
  list.forEach((s, idx) => {
    if (!s) return;
    let curId = String(s.id || '').trim();
    if (!curId || seenSpoolIds.has(curId)) {
      const base = curId || `spool-${normalizeDh(s.dh).replace(/\s+/g, '')}-${s.area || 'geral'}-${s.number || idx}`;
      let n = 2;
      while (seenSpoolIds.has(`${base}-u${n}`)) n++;
      curId = `${base}-u${n}`;
      s.id = curId;
    }
    seenSpoolIds.add(curId);
  });

  spoolWriteLocalSplit(list, { skipChillerIdbWrite: !spoolChillersIdbReady });

  return list;
}

// Salvar Spools
function spoolCompactForStorage(list) {
  return (Array.isArray(list) ? list : []).map(item => {
    if (!item || typeof item !== 'object') return item;
    const out = {};
    for (const [k, v] of Object.entries(item)) {
      if (v === undefined || v === null || v === '') continue;
      if (Array.isArray(v) && v.length === 0) continue;
      out[k] = v;
    }
    return out;
  });
}

function spoolSaveAll(spools, options = {}) {
  try {
    const previousSpools = spoolReadAllStoredSpools();
    const nextSpools = Array.isArray(spools) ? spools : [];
    const removedCount = Math.max(0, previousSpools.length - nextSpools.length);
    const isMassReduction = removedCount >= SPOOL_MASS_DELETE_MINIMUM
      && removedCount >= Math.ceil(previousSpools.length * 0.2);

    if (isMassReduction && options.allowMassDelete !== true) {
      spoolDb = previousSpools;
      toast(`Operação bloqueada: ela removeria ${removedCount} spools. A lista anterior foi preservada.`, true);
      return false;
    }

    if (isMassReduction) {
      spoolPendingRecoverySnapshot = spoolStoreRecoveryBackup(previousSpools, options.reason || 'reducao-em-massa');
    }
    spoolDb = spoolStampChangedRecords(nextSpools, previousSpools);
    if (typeof window !== 'undefined') window.__spoolIndexRev = (window.__spoolIndexRev || 0) + 1;
    const changedCount = spoolQueueChangedOperationalRecords(previousSpools, spoolDb);
    spoolTrackDeletedRecords('spools', previousSpools, spoolDb);
    if (changedCount > 0 && navigator.onLine !== false) {
      // Envia imediatamente o apontamento leve (~1KB) para o Supabase, sem depender do snapshot gigante
      spoolFlushPendingItemEvents().catch(() => false);
    }
    spoolWriteLocalSplit(spoolDb);
    const navCount = document.getElementById('navSpoolCount');
    if (navCount) navCount.textContent = spoolDb.length + spoolSupportDb.length;
    spoolMarkSyncPending();
    // Varias marcacoes seguidas geram um unico envio consolidado. O salvamento
    // local acima continua imediato, inclusive sem internet.
    spoolScheduleRemoteSync(typeof options.syncDelayMs === 'number' ? options.syncDelayMs : 350);
    return true;
  } catch (e) {
    console.error('Erro ao salvar spools:', e);
    return false;
  }
}

// Remove spools "avulsos" de Chiller (ex.: "8001" sem sufixo "-CH-...") quando já existem
// registros individuais da mesma TAG para 2+ Chillers no mesmo DH (ex.: "8001 #1-CH-4-4.1-1"...).
function spoolCleanOrphanBareChillerSpools(list) {
  const arr = Array.isArray(list) ? list : [];
  if (!arr.length) return arr;
  const unitsByDhTag = new Map();
  const extractBase = (num) => String(num || '')
    .replace(/-CH-[A-Z0-9]+(?:[-.][A-Z0-9]+)*$/i, '')
    .replace(/\s*#\d+$/, '')
    .trim()
    .toUpperCase();
  for (const it of arr) {
    if (!it || !it.number || !spoolIsChillerRecord(it)) continue;
    const m = /-(CH-[A-Z0-9]+(?:[-.][A-Z0-9]+)*)$/i.exec(String(it.number).trim());
    if (!m) continue;
    const dh = normalizeDh(it.dh);
    const base = extractBase(it.number);
    if (!base) continue;
    const k = `${dh}::${base}`;
    if (!unitsByDhTag.has(k)) unitsByDhTag.set(k, new Set());
    unitsByDhTag.get(k).add(m[1].toUpperCase());
  }
  if (!unitsByDhTag.size) return arr;

  const bareSpecs = new Map();
  const filtered = arr.filter(it => {
    if (!it || !it.number) return false;
    if (spoolIsChillerRecord(it)) return true;
    const dh = normalizeDh(it.dh);
    const base = extractBase(it.number);
    const units = unitsByDhTag.get(`${dh}::${base}`);
    if (units && units.size >= 2) {
      bareSpecs.set(`${dh}::${base}`, it);
      return false;
    }
    return true;
  });

  if (bareSpecs.size) {
    for (const it of filtered) {
      if (!spoolIsChillerRecord(it)) continue;
      const spec = bareSpecs.get(`${normalizeDh(it.dh)}::${extractBase(it.number)}`);
      if (!spec) continue;
      if (!it.diameter && spec.diameter) it.diameter = spec.diameter;
      if ((it.lengthMeters == null || it.lengthMeters === '') && spec.lengthMeters != null && spec.lengthMeters !== '') {
        it.lengthMeters = spec.lengthMeters;
      }
    }
  }
  return filtered;
}

// Deduplicação estrita de spools por DH, Setor, TAG e Parte/Sequência (ex: 1 de 2)
function spoolDeduplicateList(list) {
  const statusRank = { installed: 5, received: 4, rejected: 3, returned: 2, 'not-started': 1 };
  const map = new Map();
  spoolCleanOrphanBareChillerSpools(list || []).forEach(s => {
    if (!s || !s.number) return;
    const normDh = normalizeDh(s.dh);
    const normSec = normalizeSector(s.area);
    const numberKey = spoolTextKey(s.number);
    const partKey = spoolTextKey(spoolNormalizePart(s.part || s.seq || ''));
    const subKey = spoolCanonicalSubArea(s.subArea, normSec);
    const circuitKey = spoolTextKey(spoolResolveCircuit(s));
    // O identificador lógico remove duplicatas reais: quando há código de peça/parte específico (ex.: B-RAG-D8-1),
    // uma cópia com subArea ("Ramal FW B") e outra sem subArea representam o mesmo spool físico e devem ser unificadas.
    const key = partKey
      ? `${normDh}_${normSec}_${numberKey}_${partKey}_${circuitKey}`
      : `${normDh}_${normSec}_${numberKey}_${partKey}_${circuitKey}_${subKey}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, { ...s, dh: normDh, area: normSec });
    } else {
      const sHasStatus = Boolean(s.status && s.status !== 'not-started');
      const eHasStatus = Boolean(existing.status && existing.status !== 'not-started');
      if (eHasStatus && !sHasStatus && !s.statusResetAt) {
        if (!existing.subArea && s.subArea) map.set(key, { ...existing, subArea: s.subArea });
        return;
      }
      if (sHasStatus && !eHasStatus && !existing.statusResetAt) {
        map.set(key, { ...spoolMergeWinningRecord(existing, s), dh: normDh, area: normSec });
        return;
      }
      const r1 = statusRank[s.status] || 0;
      const r2 = statusRank[existing.status] || 0;
      const t1 = spoolRecordTimestamp(s);
      const t2 = spoolRecordTimestamp(existing);
      if (t1 > t2 || (t1 === t2 && r1 > r2)) {
        map.set(key, {
          ...spoolMergeWinningRecord(existing, s),
          dh: normDh,
          area: normSec
        });
      } else if (!existing.subArea && s.subArea) {
        map.set(key, { ...existing, subArea: s.subArea });
      }
    }
  });
  return Array.from(map.values());
}

// Merge inteligente: Supabase tem prioridade total e sincroniza planilhas completas
function spoolMergeLists(localList, remoteList) {
  return spoolDeduplicateList(spoolMergeRecordCollections(localList, remoteList));
}

function spoolScheduleRemoteSync(delayMs = SPOOL_REMOTE_SAVE_DELAY_MS) {
  spoolRemoteSaveRequested = true;
  if (spoolRemoteSaveTimer) clearTimeout(spoolRemoteSaveTimer);
  if (navigator.onLine === false || typeof supabaseRestRequest !== 'function') return;
  spoolRemoteSaveTimer = setTimeout(() => {
    spoolRemoteSaveTimer = null;
    spoolRemoteSaveRequested = false;
    spoolSyncRemote(spoolDb).catch(() => false);
  }, Math.max(0, Number(delayMs) || 0));
}

// Sync com Supabase (app_metadata - spool_registry)
function spoolSyncRemote(spools) {
  if (navigator.onLine === false) {
    spoolUpdateSyncIndicator(false);
    return Promise.resolve(false);
  }
  if (spoolRemoteSaveTimer) {
    clearTimeout(spoolRemoteSaveTimer);
    spoolRemoteSaveTimer = null;
  }
  spoolRemoteSaveRequested = false;
  const revisionAtStart = spoolDataRevision;
  const localSpools = JSON.parse(JSON.stringify(Array.isArray(spools) ? spools : []));
  const localSupports = JSON.parse(JSON.stringify(spoolSupportDb));
  const localIsometrics = JSON.parse(JSON.stringify(spoolIsoDb));
  const localDeletedState = JSON.parse(JSON.stringify(spoolDeletedState));
  const localRecoverySnapshot = spoolPendingRecoverySnapshot
    ? JSON.parse(JSON.stringify(spoolPendingRecoverySnapshot))
    : null;

  const save = async () => {
    try {
      if (typeof supabaseRestRequest !== 'function') return false;
      // Primeiro envia os apontamentos pequenos. Mesmo se o snapshot completo
      // falhar depois, os outros aparelhos conseguem recuperar cada alteracao.
      await spoolFlushPendingItemEvents();

      // Separa spools de Chillers em uma chave dedicada e leve (~120KB) e limpa lixo antigo de válvulas (-CH-4.2-1-01..-04)
      const cleanLocalSpools = localSpools.filter(it => !spoolIsStaleValveChillerGarbage(it));
      const localChillerSpools = cleanLocalSpools.filter(spoolIsChillerRecord);
      const localMainSpools = cleanLocalSpools.filter(it => !spoolIsChillerRecord(it));

      // Sincroniza primeiro o pacote leve dos Chillers (rápido: ~150ms)
      let remoteChillerSpools = [];
      try {
        const chRows = await supabaseRestRequest(`app_metadata?key=eq.${SPOOL_CHILLER_META_KEY}&select=value`, {
          flushPending: false,
          timeoutMs: 20000
        });
        remoteChillerSpools = Array.isArray(chRows) && Array.isArray(chRows[0]?.value?.spools) ? chRows[0].value.spools : [];
      } catch (_) { }

      let remoteValue = null;
      try {
        const rows = await supabaseRestRequest('app_metadata?key=eq.spool_registry&select=value', {
          flushPending: false,
          timeoutMs: 30000
        });
        remoteValue = Array.isArray(rows) ? rows[0]?.value : null;
      } catch (readError) {
        console.warn('Não foi possível conferir a versão remota dos spools antes de salvar:', readError);
        throw readError;
      }

      // Mescla item por item antes do envio. Assim, uma reprovação feita no
      // tablet não é apagada por uma lista antiga ainda aberta no computador.
      const remoteItemRecords = await spoolFetchRemoteItemRecords();
      const remoteChillerItems = remoteItemRecords.filter(spoolIsChillerRecord);
      const remoteMainItems = remoteItemRecords.filter(it => !spoolIsChillerRecord(it));
      const remoteSpools = spoolDeduplicateList(spoolMergeRecordCollections(
        remoteMainItems,
        (remoteValue?.spools || []).filter(it => !spoolIsChillerRecord(it)),
        { includeLocalOnly: true }
      ));
      const mergedRemoteChillers = spoolDeduplicateList(spoolMergeRecordCollections(
        remoteChillerItems,
        [...remoteChillerSpools, ...(remoteValue?.spools || []).filter(spoolIsChillerRecord)],
        { includeLocalOnly: true }
      ));

      // Recupera tambem apontamentos feitos por uma versao anterior deste app:
      // eles ja possuem updatedAt local mais novo, mas ainda nao tinham entrado
      // na fila pequena por item.
      spoolQueueNewerItemRecords(localMainSpools, remoteSpools);
      spoolQueueNewerItemRecords(localChillerSpools, mergedRemoteChillers);
      await spoolFlushPendingItemEvents();

      const mergedDeletedState = {
        spools: spoolMergeTombstones(localDeletedState.spools, remoteValue?.deletedSpools),
        supports: spoolMergeTombstones(localDeletedState.supports, remoteValue?.deletedSupports),
        isometrics: spoolMergeTombstones(localDeletedState.isometrics, remoteValue?.deletedIsometrics)
      };
      const mergedMainSpools = remoteValue?.spools
        ? spoolDeduplicateList(spoolMergeRecordCollections(localMainSpools, remoteSpools, { includeLocalOnly: true, deletedRecords: mergedDeletedState.spools }))
        : spoolDeduplicateList(localMainSpools);
      const mergedChillerSpools = spoolDeduplicateList(spoolMergeRecordCollections(
        localChillerSpools,
        mergedRemoteChillers.filter(it => !spoolIsStaleValveChillerGarbage(it)),
        { includeLocalOnly: true, deletedRecords: mergedDeletedState.spools }
      )).filter(it => !spoolIsStaleValveChillerGarbage(it));
      const mergedSpools = spoolDeduplicateList([...mergedMainSpools, ...mergedChillerSpools]);
      const mergedSupports = spoolMergeRecordCollections(localSupports, remoteValue?.supports, { includeLocalOnly: true, kind: 'support', deletedRecords: mergedDeletedState.supports });
      const mergedIsometrics = spoolMergeRecordCollections(localIsometrics, remoteValue?.isometrics, { includeLocalOnly: true, kind: 'iso', deletedRecords: mergedDeletedState.isometrics });
      const recoverySnapshots = spoolMergeRecoverySnapshots(remoteValue?.recoverySnapshots, localRecoverySnapshot);

      // Envia primeiro o pacote dedicado dos Chillers (leve e instantâneo)
      if (mergedChillerSpools.length > 0 || remoteChillerSpools.length > 0) {
        await supabaseRestRequest('app_metadata?on_conflict=key', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify({
            key: SPOOL_CHILLER_META_KEY,
            value: {
              updatedAt: new Date().toISOString(),
              updatedBy: (window.currentUser?.name) || 'Pedro Alves',
              spools: spoolCompactForStorage(mergedChillerSpools),
              version: 1
            }
          }),
          queueOffline: false,
          timeoutMs: 25000
        });
      }

      const payload = {
        updatedAt: new Date().toISOString(),
        updatedBy: (window.currentUser?.name) || 'Pedro Alves',
        spools: spoolCompactForStorage(mergedMainSpools),
        supports: spoolCompactForStorage(mergedSupports),
        isometrics: spoolCompactForStorage(mergedIsometrics),
        deletedSpools: mergedDeletedState.spools,
        deletedSupports: mergedDeletedState.supports,
        deletedIsometrics: mergedDeletedState.isometrics,
        recoverySnapshots,
        version: 8
      };
      await supabaseRestRequest('app_metadata?on_conflict=key', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({ key: 'spool_registry', value: payload }),
        // O estado de spool ja possui fila local propria. Duplicar este payload
        // enorme na fila generica causava o aviso pendente preso e quota cheia.
        queueOffline: false,
        timeoutMs: 45000
      });
      try { localStorage.setItem(SPOOL_REMOTE_UPDATED_AT_KEY, payload.updatedAt); } catch (error) { }

      // Não substitui uma edição que aconteceu enquanto o envio estava em andamento.
      if (revisionAtStart === spoolDataRevision) {
        spoolDb = mergedSpools;
        spoolSupportDb = mergedSupports;
        spoolIsoDb = mergedIsometrics;
        spoolDeletedState = mergedDeletedState;
        const persistSynced = () => {
          spoolWriteLocalSplit(spoolDb);
          localStorage.setItem(SPOOL_SUPPORT_STORE_KEY, JSON.stringify(spoolCompactForStorage(spoolSupportDb)));
          localStorage.setItem(SPOOL_ISO_STORE_KEY, JSON.stringify(spoolCompactForStorage(spoolIsoDb)));
          localStorage.setItem(SPOOL_DELETED_STORE_KEY, JSON.stringify(spoolDeletedState));
        };
        try {
          persistSynced();
        } catch (quotaErr) {
          try {
            localStorage.removeItem(SPOOL_BACKUP_STORE_KEY);
            localStorage.removeItem('obraflow_spool_geom_cache_v1');
            localStorage.removeItem('obraflow_spool_geom_cache_v2');
            localStorage.removeItem('obraflow_proj_caderno_geom_v1');
            localStorage.removeItem(SPOOL_LOG_KEY);
            persistSynced();
          } catch (retryErr) {
            console.warn('Spools sincronizados no Supabase, mas localStorage está cheio:', retryErr);
          }
        }
        if (!localRecoverySnapshot || spoolPendingRecoverySnapshot?.id === localRecoverySnapshot.id) {
          spoolPendingRecoverySnapshot = null;
        }
        spoolClearPendingSync();
      }
      spoolUpdateSyncIndicator(true);
      if (spoolHasPendingSync() || spoolRemoteSaveRequested) {
        spoolScheduleRemoteSync();
      }
      return true;
    } catch (e) {
      console.warn('Falha no upload de spools para Supabase:', e);
      spoolUpdateSyncIndicator(false);
      return false;
    }
  };

  spoolRemoteSaveChain = spoolRemoteSaveChain.catch(() => false).then(save);
  return spoolRemoteSaveChain;
}

// Baixar spools do Supabase (compartilhado entre Netlify, localhost e mobile)
async function syncSpoolsFromSupabase(options = {}) {
  if (spoolActiveDownloadSync) return spoolActiveDownloadSync;
  if (typeof supabaseRestRequest !== 'function' || navigator.onLine === false) return false;
  const force = options.force === true;
  const now = Date.now();
  if (!force && now - spoolLastRemoteCheckAt < 60000) return true;
  spoolLastRemoteCheckAt = now;
  spoolActiveDownloadSync = (async () => {
    try {
      // Sempre busca o pacote leve dos Chillers (independente do spool_registry grande)
      let remoteChillerSpools = [];
      try {
        const chRows = await supabaseRestRequest(`app_metadata?key=eq.${SPOOL_CHILLER_META_KEY}&select=value`, {
          flushPending: false,
          timeoutMs: 20000
        });
        remoteChillerSpools = Array.isArray(chRows) && Array.isArray(chRows[0]?.value?.spools) ? chRows[0].value.spools : [];
      } catch (_) { }

      let knownRemoteUpdatedAt = '';
      try { knownRemoteUpdatedAt = localStorage.getItem(SPOOL_REMOTE_UPDATED_AT_KEY) || ''; } catch (error) { }
      if (knownRemoteUpdatedAt && !force) {
        // Filtra pelo JSONB value.updatedAt e retorna só a chave. O snapshot inteiro
        // só é lido quando o servidor mudou, mas Chillers e apontamentos rápidos são sempre mesclados!
        const markerRows = await supabaseRestRequest(
          `app_metadata?key=eq.spool_registry&select=key&value->>updatedAt=neq.${encodeURIComponent(knownRemoteUpdatedAt)}`,
          { flushPending: false, timeoutMs: 15000 }
        );
        if (!Array.isArray(markerRows) || markerRows.length === 0) {
          if (spoolPendingItemEvents.length) {
            await spoolFlushPendingItemEvents().catch(() => false);
          }
          const fastItems = await spoolFetchRemoteItemRecords();
          const incoming = [...remoteChillerSpools, ...(fastItems || [])];
          if (incoming.length) {
            spoolDb = spoolDeduplicateList(spoolMergeRecordCollections(
              spoolDb,
              incoming,
              { includeLocalOnly: true, deletedRecords: spoolDeletedState.spools }
            ));
            spoolWriteLocalSplit(spoolDb);
            if (window.ProjetosVistas && window.ProjetosVistas.isMounted()) window.ProjetosVistas.refreshSpools();
          }
          if (spoolHasPendingSync()) {
            spoolScheduleRemoteSync(100);
          }
          return true;
        }
      }

      const rows = await supabaseRestRequest('app_metadata?key=eq.spool_registry&select=value', {
        flushPending: false,
        timeoutMs: 30000
      });
      const remoteValue = Array.isArray(rows) ? rows[0]?.value : null;
      if (!remoteValue || !Array.isArray(remoteValue.spools)) return false;

      const remoteItemRecords = await spoolFetchRemoteItemRecords();
      const remoteSpools = spoolDeduplicateList(spoolMergeRecordCollections(
        remoteItemRecords,
        [...remoteValue.spools, ...remoteChillerSpools].filter(it => !spoolIsStaleValveChillerGarbage(it)),
        { includeLocalOnly: true }
      )).filter(it => !spoolIsStaleValveChillerGarbage(it));
      const pendingLocal = spoolHasPendingSync();
      const localHasNewerSpool = spoolHasNewerLocalRecords(spoolDb, remoteSpools);
      const localHasNewerSupport = spoolHasNewerLocalRecords(spoolSupportDb, remoteValue.supports);
      const localHasNewerIso = spoolHasNewerLocalRecords(spoolIsoDb, remoteValue.isometrics);
      spoolDeletedState = {
        spools: spoolMergeTombstones(spoolDeletedState.spools, remoteValue.deletedSpools),
        supports: spoolMergeTombstones(spoolDeletedState.supports, remoteValue.deletedSupports),
        isometrics: spoolMergeTombstones(spoolDeletedState.isometrics, remoteValue.deletedIsometrics)
      };
      const localHasMissingRemoteSpool = spoolHasLocalOnlyRecords(spoolDb, remoteSpools, spoolDeletedState.spools);
      const localHasMissingRemoteSupport = spoolHasLocalOnlyRecords(spoolSupportDb, remoteValue.supports, spoolDeletedState.supports);
      const localHasMissingRemoteIso = spoolHasLocalOnlyRecords(spoolIsoDb, remoteValue.isometrics, spoolDeletedState.isometrics);
      if (localHasNewerSpool) {
        spoolQueueNewerItemRecords(spoolDb, remoteSpools);
        await spoolFlushPendingItemEvents();
      }
      spoolDb = spoolDeduplicateList(spoolMergeRecordCollections(spoolDb, remoteSpools, { includeLocalOnly: true, deletedRecords: spoolDeletedState.spools }));
      if (Array.isArray(remoteValue.supports)) {
        spoolSupportDb = spoolMergeRecordCollections(spoolSupportDb, remoteValue.supports, { includeLocalOnly: true, kind: 'support', deletedRecords: spoolDeletedState.supports });
      }
      if (Array.isArray(remoteValue.isometrics)) {
        spoolIsoDb = spoolMergeRecordCollections(spoolIsoDb, remoteValue.isometrics, { includeLocalOnly: true, kind: 'iso', deletedRecords: spoolDeletedState.isometrics });
      }
      if (remoteValue.updatedAt) {
        try { localStorage.setItem(SPOOL_REMOTE_UPDATED_AT_KEY, String(remoteValue.updatedAt)); } catch (error) { }
      }
      spoolWriteLocalSplit(spoolDb);
      try {
        localStorage.setItem(SPOOL_SUPPORT_STORE_KEY, JSON.stringify(spoolCompactForStorage(spoolSupportDb)));
        localStorage.setItem(SPOOL_ISO_STORE_KEY, JSON.stringify(spoolCompactForStorage(spoolIsoDb)));
        localStorage.setItem(SPOOL_DELETED_STORE_KEY, JSON.stringify(spoolDeletedState));
      } catch (e) { }
      const navCount = document.getElementById('navSpoolCount');
      if (navCount) navCount.textContent = spoolDb.length + spoolSupportDb.length;
      if (window.location.hash === '#spools') renderSpools();
      spoolUpdateSyncIndicator(true);
      if (pendingLocal || localHasNewerSpool || localHasNewerSupport || localHasNewerIso
        || localHasMissingRemoteSpool || localHasMissingRemoteSupport || localHasMissingRemoteIso) {
        return await spoolSyncRemote(spoolDb);
      }
      return true;
    } catch (e) {
      console.warn('Falha ao baixar spools do Supabase:', e);
      spoolUpdateSyncIndicator(false);
      return false;
    } finally {
      spoolActiveDownloadSync = null;
    }
  })();
  return spoolActiveDownloadSync;
}
window.syncSpoolsFromSupabase = syncSpoolsFromSupabase;
window.syncSpoolProjectsFromSupabase = syncSpoolsFromSupabase;
window.spoolPendingSyncCount = spoolPendingSyncCount;

// Versoes anteriores colocavam o JSON completo de spools na fila generica.
// Recupera esse ultimo retrato antes de remover a mutacao antiga, evitando que
// uma marcacao feita no tablet seja descartada durante a atualizacao do app.
async function spoolRecoverLegacyOfflineMutation() {
  const manager = window.ObraflowOfflineSync;
  if (!manager?.list || !manager?.complete) return 0;
  const records = (await manager.list()).filter(record =>
    record?.table === 'app_metadata' && record?.resource === 'spool_registry'
  );
  if (!records.length) return 0;

  let recovered = false;
  for (const record of records) {
    try {
      const body = typeof record.body === 'string' ? JSON.parse(record.body) : record.body;
      const snapshot = body?.value;
      if (snapshot && Array.isArray(snapshot.spools)) {
        spoolDeletedState = {
          spools: spoolMergeTombstones(spoolDeletedState.spools, snapshot.deletedSpools),
          supports: spoolMergeTombstones(spoolDeletedState.supports, snapshot.deletedSupports),
          isometrics: spoolMergeTombstones(spoolDeletedState.isometrics, snapshot.deletedIsometrics)
        };
        spoolDb = spoolDeduplicateList(spoolMergeRecordCollections(
          spoolDb,
          snapshot.spools,
          { includeLocalOnly: true, deletedRecords: spoolDeletedState.spools }
        ));
        spoolSupportDb = spoolMergeRecordCollections(
          spoolSupportDb,
          snapshot.supports,
          { includeLocalOnly: true, kind: 'support', deletedRecords: spoolDeletedState.supports }
        );
        spoolIsoDb = spoolMergeRecordCollections(
          spoolIsoDb,
          snapshot.isometrics,
          { includeLocalOnly: true, kind: 'iso', deletedRecords: spoolDeletedState.isometrics }
        );
        recovered = true;
      }
    } catch (error) {
      console.warn('Fila antiga de spools invalida; mantendo a copia local atual:', error);
    }
    await manager.complete(record);
  }

  if (recovered) {
    localStorage.setItem(SPOOL_STORE_KEY, JSON.stringify(spoolDb));
    localStorage.setItem(SPOOL_SUPPORT_STORE_KEY, JSON.stringify(spoolSupportDb));
    localStorage.setItem(SPOOL_ISO_STORE_KEY, JSON.stringify(spoolIsoDb));
    localStorage.setItem(SPOOL_DELETED_STORE_KEY, JSON.stringify(spoolDeletedState));
    spoolMarkSyncPending();
    spoolScheduleRemoteSync(100);
    if (window.location.hash === '#spools') renderSpools();
  }
  await manager.refresh?.();
  return records.length;
}

function spoolUpdateSyncIndicator(synced) {
  const badge = document.getElementById('spoolSyncBadge');
  if (!badge) return;
  const viewCount = spoolControlView === 'supports' ? spoolSupportDb.length : spoolDb.length;
  const viewLabel = spoolControlView === 'supports' ? 'suportes' : 'spools';
  if (synced && !spoolHasPendingSync()) {
    badge.innerHTML = `<span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#10b981; margin-right:4px;"></span> Online (${viewCount} ${viewLabel}) • Supabase Sincronizado`;
    badge.style.color = '#065f46';
  } else {
    badge.innerHTML = `<span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#f59e0b; margin-right:4px;"></span> Salvo neste aparelho (${viewCount} ${viewLabel}) • aguardando envio`;
    badge.style.color = '#92400e';
  }
}

// Data local no formato YYYY-MM-DD (respeita fuso horário local e evita divergência após 21h em UTC-3)
function getLocalDateStr(d = new Date()) {
  if (typeof d === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
    d = new Date(d);
  }
  if (!(d instanceof Date) || isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Hora atual no fuso local (HH:mm)
function getLocalTimeStr(d = new Date()) {
  if (typeof d === 'string' && d.includes('T')) d = new Date(d);
  if (!(d instanceof Date) || isNaN(d.getTime())) d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

// Formata timestamp/ISO para hora local do navegador (evita discrepâncias de fuso)
function formatSpoolTime(raw) {
  if (!raw) return '';
  const str = String(raw).trim();
  if (/^\d{2}:\d{2}$/.test(str)) return str;
  if (/^\d{2}:\d{2}:\d{2}/.test(str)) return str.slice(0, 5);
  try {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `${hh}:${mm}`;
    }
  } catch (e) { }
  const m = str.match(/T?(\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : '';
}

// Cria timestamp ISO combinando data local e hora local selecionada
// Extrai string YYYY-MM-DD no fuso local a partir de qualquer string de data/ISO
function formatSpoolLocalDate(raw) {
  if (!raw) return '';
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  try {
    const d = new Date(raw);
    if (!isNaN(d.getTime())) return getLocalDateStr(d);
  } catch (e) { }
  return String(raw).slice(0, 10);
}

function buildIsoFromLocalDateAndTime(dateStr, timeStr) {
  if (!dateStr) return '';
  const time = timeStr && /^\d{2}:\d{2}/.test(timeStr) ? timeStr.slice(0, 5) : getLocalTimeStr();
  let year, month, day;
  if (dateStr.includes('-')) {
    [year, month, day] = dateStr.split('-').map(Number);
  } else if (dateStr.includes('/')) {
    [day, month, year] = dateStr.split('/').map(Number);
  } else {
    return '';
  }
  const [hours, minutes] = time.split(':').map(Number);
  const d = new Date(year, month - 1, day, hours || 0, minutes || 0, 0);
  return d.toISOString();
}

// Base principal de spools
let spoolDb = spoolLoadAll().filter(it => !spoolIsStaleValveChillerGarbage(it));
spoolLastSavedSnapshot = spoolDb.map(it => ({ ...it }));
// Hidrata também do IndexedDB (onde spools principais e de Chillers ficam salvos sem limite de 5MB)
spoolChillersIdbPromise = Promise.all([spoolLoadMainFromIdb(), spoolLoadChillersFromIdb()]).then(([idbMain, idbChillers]) => {
  spoolChillersIdbReady = true;
  const combinedIdb = [
    ...(Array.isArray(idbMain) ? idbMain : []),
    ...(Array.isArray(idbChillers) ? idbChillers : [])
  ].filter(it => !spoolIsStaleValveChillerGarbage(it));
  if (!combinedIdb.length) return;
  spoolDb = spoolDeduplicateList(spoolMergeRecordCollections(
    combinedIdb,
    spoolDb,
    { includeLocalOnly: true, deletedRecords: spoolDeletedState.spools }
  ));
  spoolLastSavedSnapshot = spoolDb.map(it => ({ ...it }));
  const navCount = document.getElementById('navSpoolCount');
  if (navCount) navCount.textContent = spoolDb.length + spoolSupportDb.length;
  if (window.ProjetosVistas && window.ProjetosVistas.isMounted()) window.ProjetosVistas.refreshSpools();
  if (window.location.hash === '#spools' && typeof renderSpools === 'function') renderSpools();
}).catch(() => { spoolChillersIdbReady = true; });
window.spoolWaitChillersIdb = () => spoolChillersIdbPromise || Promise.resolve();
let spoolSupportDb = spoolLoadAuxiliary('support');
let spoolIsoDb = spoolLoadAuxiliary('iso');
let spoolDeletedState = spoolLoadDeletedState();
let spoolDataRevision = 0;
let spoolRemoteSaveChain = Promise.resolve(true);
let spoolActiveDownloadSync = null;
let spoolLastRemoteCheckAt = 0;
let spoolRemoteSaveTimer = null;
let spoolRemoteSaveRequested = false;
let spoolPendingRecoverySnapshot = null;
let spoolPendingItemEvents = spoolLoadPendingItemEvents();

// Auto-salvar apenas os dados sanitizados. Não reinsere setores ou spools que
// tenham sido removidos/substituídos por uma planilha importada.
if (spoolDb.length > 0) {
  spoolWriteLocalSplit(spoolDb, { skipChillerIdbWrite: !spoolChillersIdbReady });
}

// Estado da Aplicação
// Se o setor ou DH gravados estiverem vazios de dados enquanto houver spools, inicia com 'all' para garantir visualização imediata
let spoolActiveSector = localStorage.getItem('obraflow_spool_active_sector') || 'all';
let spoolActiveSubArea = localStorage.getItem('obraflow_spool_active_subarea') || 'all';
let spoolActiveDh = localStorage.getItem('obraflow_spool_active_dh') || 'ALL';
let spoolStatusFilter = [];
const SPOOL_STATUS_OPTIONS = [
  { value: 'not-started', label: '\u26aa Pendente' },
  { value: 'received', label: '\ud83d\udfe1 Recebido' },
  { value: 'received-today', label: '\ud83d\udfe0 Recebido Hoje' },
  { value: 'installed', label: '\ud83d\udfe2 Instalado' },
  { value: 'installed-today', label: '\ud83d\udd35 Instalado Hoje' },
  { value: 'rejected', label: '\ud83d\udd34 Reprovado (Quarentena)' },
  { value: 'returned', label: '\u21a9\ufe0f Devolvido' }
];
function spoolHasStatusFilter() { return spoolStatusFilter.length > 0; }
function spoolMatchesStatus(status, item = null) {
  if (!spoolHasStatusFilter()) return true;
  if (spoolStatusFilter.includes(status)) return true;
  if (status === 'not-started' && spoolStatusFilter.includes('pending')) return true;
  const todayStr = getLocalDateStr();
  if (status === 'installed' && spoolStatusFilter.includes('installed-today') && item) {
    const instDate = item.installedDate || (item.installedAt ? formatSpoolLocalDate(item.installedAt) : '');
    if (instDate === todayStr) return true;
  }
  if (status === 'received' && spoolStatusFilter.includes('received-today') && item) {
    const recDate = item.receivedDate || (item.receivedAt ? formatSpoolLocalDate(item.receivedAt) : '');
    if (recDate === todayStr) return true;
  }
  return false;
}
let spoolMultiFilters = {
  dh: spoolActiveDh === 'ALL' ? [] : [spoolActiveDh],
  sector: spoolActiveSector === 'all' ? [] : [spoolActiveSector],
  subarea: spoolActiveSubArea === 'all' ? [] : [spoolActiveSubArea],
  type: [],
  diameter: []
};
function spoolHasMultiFilters() {
  return Object.values(spoolMultiFilters).some(values => values.length > 0);
}
function spoolMultiFilterSummaryParts() {
  const typeLabels = { straight: 'Trecho Reto', branch: 'Deriva\u00e7\u00e3o', valve: 'V\u00e1lvula' };
  const definitions = [
    ['dh', 'DH', value => value],
    ['sector', 'Setor', value => spoolGetSectorMeta(value, spoolDb).name || value],
    ['subarea', 'Sub\u00e1rea', value => spoolSubAreaDisplayName(value, spoolDb, 'all') || value],
    ['type', 'Classifica\u00e7\u00e3o', value => typeLabels[value] || value],
    ['diameter', 'Di\u00e2metro', value => value]
  ];
  return definitions.filter(([key]) => spoolMultiFilters[key].length)
    .map(([key, label, format]) => [label, spoolMultiFilters[key].map(value => format(value)).join(', ')]);
}
function spoolRenderMultiFilter(id, key, label, allLabel, options) {
  const selected = spoolMultiFilters[key] || [];
  const summary = selected.length === 1
    ? options.find(option => option.value === selected[0])?.label || '1 selecionado'
    : selected.length > 1 ? `${selected.length} selecionados` : allLabel;
  return `<div class="spool-filter-group">
    <label class="spool-filter-label" for="${id}">${label}</label>
    <details id="${id}" class="spool-status-multiselect">
      <summary><span>${summary}</span></summary>
      <div class="spool-status-options">
        <label><input type="checkbox" value="all" ${selected.length ? '' : 'checked'} onchange="spoolToggleMultiFilter('${key}', this.value, this.checked)"> ${allLabel}</label>
        ${options.map(option => `<label><input type="checkbox" value="${esc(option.value)}" ${selected.includes(option.value) ? 'checked' : ''} onchange="spoolToggleMultiFilter('${key}', this.value, this.checked)"> ${option.label}</label>`).join('')}
      </div>
    </details>
  </div>`;
}
function spoolToggleMultiFilter(key, value, checked) {
  if (!Object.prototype.hasOwnProperty.call(spoolMultiFilters, key)) return;
  if (value === 'all') {
    spoolMultiFilters[key] = [];
  } else {
    const selected = new Set(spoolMultiFilters[key]);
    if (checked) selected.add(value);
    else selected.delete(value);
    spoolMultiFilters[key] = [...selected];
  }

  // The main bar replaces any single-value scope selected from the map.
  if (key === 'dh') {
    spoolActiveDh = 'ALL';
    localStorage.setItem('obraflow_spool_active_dh', 'ALL');
  } else if (key === 'sector') {
    spoolActiveSector = 'all';
    spoolActiveSubArea = 'all';
    spoolMultiFilters.subarea = [];
    localStorage.setItem('obraflow_spool_active_sector', 'all');
    localStorage.setItem('obraflow_spool_active_subarea', 'all');
  } else if (key === 'subarea') {
    spoolActiveSubArea = 'all';
    localStorage.setItem('obraflow_spool_active_subarea', 'all');
  } else if (key === 'type') {
    spoolTypeFilter = 'all';
    if (['straight', 'valve', 'branch'].includes(spoolListFilter)) spoolListFilter = 'all';
  } else if (key === 'diameter') {
    spoolDiameterFilter = 'all';
  }
  spoolRenderPage = 1;
  spoolKeepOnlyVisibleSelection();
  renderSpools();
  const filterIds = { dh: 'spoolFilterDhSelect', sector: 'spoolFilterSectorSelect', subarea: 'spoolFilterSubAreaSelect', type: 'spoolFilterTypeSelect', diameter: 'spoolFilterDiaSelect' };
  const filter = document.getElementById(filterIds[key]);
  if (filter && value !== 'all') filter.open = true;
}

if (!window.__spoolMultiselectAutoCloseBound) {
  window.__spoolMultiselectAutoCloseBound = true;
  const spoolCloseOpenMultiselects = (event) => {
    const openMenus = document.querySelectorAll('details.spool-status-multiselect[open]');
    if (!openMenus.length) return;
    openMenus.forEach(details => {
      if (!event || !details.contains(event.target)) {
        details.open = false;
      }
    });
  };
  document.addEventListener('pointerdown', spoolCloseOpenMultiselects);
  document.addEventListener('click', spoolCloseOpenMultiselects);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') spoolCloseOpenMultiselects(null);
  });
}
let spoolTypeFilter = 'all'; // 'all', 'straight', 'valve', 'branch'
let spoolDiameterFilter = 'all';
let spoolListFilter = 'all';
let spoolSearchTerm = '';
let spoolSearchRenderTimer = null;
let spoolRenderPage = 1;
let spoolSelectedDate = getLocalDateStr(); // YYYY-MM-DD no fuso local
let spoolDateFilterMode = 'all'; // 'all' (todas as datas), 'activity' (atividade no dia), 'installed' (instalados no dia), 'received' (recebidos no dia)
let spoolSafeTapMode = localStorage.getItem('obraflow_spool_safe_tap') !== 'false'; // Padrão: Modo Seguro (sem risco de desmarcar no tablet)
let spoolMapCollapsed = localStorage.getItem('obraflow_spool_map_collapsed') === 'true'; // Recolher mapa de spools
let spoolMultiSelectMode = false;
let spoolSelectedIds = new Set();
let spoolControlView = ['supports', 'planta3d'].includes(localStorage.getItem('obraflow_spool_control_view')) ? localStorage.getItem('obraflow_spool_control_view') : 'spools';
let spoolAuxStatusFilter = 'all';
let spoolAuxSearchTerm = '';
let spoolAuxTypeFilter = 'all';
let spoolAuxSourceFilter = 'all';
let spoolAuxPage = 1;
let spoolAuxPageSize = 80;
let spoolAuxSelectedIds = new Set();
let spoolSupSummaryOpen = localStorage.getItem('obraflow_sup_summary_open') !== 'false';
let spoolSupSummaryMode = localStorage.getItem('obraflow_sup_summary_mode') === 'matrix' ? 'matrix' : 'sectors';
let spoolSupSummarySort = localStorage.getItem('obraflow_sup_summary_sort') === 'code' ? 'code' : 'qty';
let spoolPendingProtectedDelete = null;
let spoolSortMode = localStorage.getItem('obraflow_spool_sort_mode') || 'tag_asc';
if (spoolSortMode === 'status_first') {
  spoolSortMode = 'tag_asc';
  localStorage.setItem('obraflow_spool_sort_mode', 'tag_asc');
}
let spoolCustomPageSize = Number(localStorage.getItem('obraflow_spool_page_size')) || 0; // 0 = padrão (160 desktop / 80 mobile), ou 300, ou -1 (todos)
const spoolCollator = (typeof Intl !== 'undefined' && Intl.Collator) ? new Intl.Collator('pt-BR', { numeric: true }) : { compare: (a, b) => String(a).localeCompare(String(b)) };

if (spoolActiveSector === 'all') {
  spoolActiveSubArea = 'all';
}

function formatSpoolDateDisplay(d) {
  if (!d) return '—';
  if (d.includes('T')) d = d.slice(0, 10);
  const parts = d.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return d;
}

function formatSpoolDateShort(d) {
  if (!d) return '';
  if (d.includes('T')) d = d.slice(0, 10);
  const parts = d.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}`;
  return d;
}

// A busca e os filtros tecnicos precisam ter a mesma leitura na lista e no
// mapa de progresso. Status e data ficam fora do denominador do mapa: filtrar
// apenas "Instalado" nao pode transformar um setor incompleto em 100%.
function spoolParseSearchTerms(rawTerm = spoolSearchTerm) {
  const seen = new Set();
  return String(rawTerm || '')
    .split(/[,;\n]+/)
    .map(term => term.trim())
    .filter(term => {
      const key = term.toLocaleLowerCase('pt-BR');
      if (!term || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function spoolIsTagListSearch(rawTerm = spoolSearchTerm) {
  return /[,;\n]/.test(String(rawTerm || '')) && spoolParseSearchTerms(rawTerm).length > 0;
}

function spoolNormalizeTagSearchValue(value) {
  return String(value || '')
    .toLocaleLowerCase('pt-BR')
    .trim()
    .replace(/^(?:tag|spool|tubo)\s*[:#-]?\s*/i, '')
    .replace(/[()[\]]/g, ' ')
    .replace(/\s+/g, ' ');
}

function spoolMatchesTagToken(spool, rawToken) {
  const token = spoolNormalizeTagSearchValue(rawToken);
  if (!token) return false;

  const number = spoolNormalizeTagSearchValue(spool?.number);
  const baseNumber = typeof spoolBaseTagCode === 'function'
    ? spoolNormalizeTagSearchValue(spoolBaseTagCode(spool?.number))
    : number;
  const part = spoolNormalizeTagSearchValue(spool?.part || spool?.seq);
  const display = spoolNormalizeTagSearchValue(spoolDisplayNumber(spool));
  const numberWithPart = [number, part].filter(Boolean).join(' ');

  // In list mode tags are exact. This prevents "1104" from also returning
  // "11040", while a tag without a part still returns all of its parts and #N instances.
  return token === number || token === baseNumber || token === display || token === numberWithPart;
}

function spoolGetTagSearchSummary(list, rawTerm = spoolSearchTerm) {
  const terms = spoolParseSearchTerms(rawTerm);
  const source = Array.isArray(list) ? list : [];
  const foundTerms = terms.filter(term => source.some(spool => spoolMatchesTagToken(spool, term)));
  const foundKeys = new Set(foundTerms.map(term => term.toLocaleLowerCase('pt-BR')));
  return {
    terms,
    foundTerms,
    missingTerms: terms.filter(term => !foundKeys.has(term.toLocaleLowerCase('pt-BR'))),
    matchedSpools: source.length
  };
}

function spoolMatchesSearchTerm(spool, rawTerm = spoolSearchTerm) {
  if (spoolIsTagListSearch(rawTerm)) {
    return spoolParseSearchTerms(rawTerm).some(term => spoolMatchesTagToken(spool, term));
  }

  const q = String(rawTerm || '').toLowerCase().trim();
  if (!q) return true;

  // Normalização de busca para DH (ex: 'dh4', 'dh 4', 'dh-04', 'dh04' -> match 'DH 04')
  const normalizeForSearch = s => String(s || '').toLowerCase().replace(/[-\s]/g, '').replace(/dh0*(\d+)/, (m, g) => 'dh' + g);
  const qNormDh = normalizeForSearch(q);
  const spoolNormDh = normalizeForSearch(spool.dh);
  const dhMatch = qNormDh && spoolNormDh && (qNormDh === spoolNormDh || spoolNormDh.includes(qNormDh));

  // Mapeamento de termos de status em português
  const statusLabels = {
    'installed': ['instalado', 'instalados', 'instalada', 'instaladas', 'montado', 'montados'],
    'received': ['recebido', 'recebidos', 'recebida', 'recebidas', 'entregue', 'chegou'],
    'not-started': ['pendente', 'pendentes', 'a instalar', 'nao iniciado', 'não iniciado'],
    'rejected': ['reprovado', 'reprovados', 'quarentena', 'bloqueado'],
    'returned': ['devolvido', 'devolvidos', 'devolucao', 'devolução']
  };
  const statusTerms = statusLabels[spool.status] || [];
  const statusMatch = statusTerms.some(term => term.includes(q) || q.includes(term));

  if (dhMatch || statusMatch) return true;

  return [
    spool.number,
    spool.part || spool.seq,
    spool.subArea,
    spool.dh,
    spoolSectorDisplayName(spool),
    spool.diameter,
    spool.lengthMeters,
    spool.notes,
    spool.rejectedReason,
    spool.returnedReason
  ].some(value => String(value || '').toLowerCase().includes(q));
}

function spoolSortList(list, mode = spoolSortMode) {
  if (!Array.isArray(list) || list.length <= 1) return list || [];
  const copy = [...list];

  if (mode === 'status_first') {
    const statusWeight = {
      'installed': 1,
      'received': 2,
      'rejected': 3,
      'returned': 4,
      'not-started': 5
    };
    return copy.sort((a, b) => {
      const wa = statusWeight[a.status] || 5;
      const wb = statusWeight[b.status] || 5;
      if (wa !== wb) return wa - wb;
      return spoolCollator.compare(String(a.number || ''), String(b.number || ''));
    });
  }

  if (mode === 'tag_asc') {
    return copy.sort((a, b) => spoolCollator.compare(String(a.number || ''), String(b.number || '')));
  }

  if (mode === 'tag_desc') {
    return copy.sort((a, b) => spoolCollator.compare(String(b.number || ''), String(a.number || '')));
  }

  if (mode === 'status_last') {
    const statusWeight = {
      'not-started': 1,
      'rejected': 2,
      'returned': 3,
      'received': 4,
      'installed': 5
    };
    return copy.sort((a, b) => {
      const wa = statusWeight[a.status] || 1;
      const wb = statusWeight[b.status] || 1;
      if (wa !== wb) return wa - wb;
      return spoolCollator.compare(String(a.number || ''), String(b.number || ''));
    });
  }

  return copy; // 'original'
}

function spoolProgressTypeFilters() {
  return [
    spoolTypeFilter !== 'all' ? spoolTypeFilter : '',
    ...spoolMultiFilters.type,
    ['straight', 'valve', 'branch'].includes(spoolListFilter) ? spoolListFilter : ''
  ].filter(Boolean);
}

function spoolFilterProgressScope(sourceList) {
  const typeFilters = spoolProgressTypeFilters();
  return (Array.isArray(sourceList) ? sourceList : []).filter(spool => {
    if (spoolActiveDh !== 'ALL' && normalizeDh(spool.dh) !== normalizeDh(spoolActiveDh)) return false;
    if (spoolMultiFilters.dh.length && !spoolMultiFilters.dh.some(dh => normalizeDh(spool.dh) === normalizeDh(dh))) return false;
    if (spoolMultiFilters.sector.length && !spoolMultiFilters.sector.includes(spool.area)) return false;
    if (spoolActiveSubArea !== 'all') {
      const itemSubArea = spoolCanonicalSubArea(spool.subArea, spool.area);
      const targetSubArea = spoolCanonicalSubArea(spoolActiveSubArea, spoolActiveSector);
      if (itemSubArea !== targetSubArea) return false;
    }
    if (spoolMultiFilters.subarea.length && !spoolMultiFilters.subarea.some(subarea =>
      spoolCanonicalSubArea(spool.subArea, spool.area) === spoolCanonicalSubArea(subarea, spool.area)
    )) return false;
    if (typeFilters.length && !typeFilters.includes(spool.type)) return false;
    if (spoolDiameterFilter !== 'all' && spool.diameter !== spoolDiameterFilter) return false;
    if (spoolMultiFilters.diameter.length && !spoolMultiFilters.diameter.includes(spool.diameter)) return false;
    return spoolMatchesSearchTerm(spool);
  });
}

function spoolProgressScopeLabel() {
  const labels = [];
  const typeLabels = { straight: 'Trechos retos', valve: 'Válvulas', branch: 'Derivações' };
  const typeFilters = [...new Set(spoolProgressTypeFilters())];
  if (typeFilters.length === 1) labels.push(typeLabels[typeFilters[0]] || typeFilters[0]);
  else if (typeFilters.length > 1) labels.push('Classificações combinadas');
  const activeDias = spoolMultiFilters.diameter.length
    ? spoolMultiFilters.diameter
    : (spoolDiameterFilter !== 'all' ? [spoolDiameterFilter] : []);
  if (activeDias.length === 1) labels.push(`Ø ${activeDias[0]}`);
  else if (activeDias.length > 1) labels.push(`${activeDias.length} diâmetros`);
  const activeSubs = spoolMultiFilters.subarea.length
    ? spoolMultiFilters.subarea
    : (spoolActiveSubArea !== 'all' ? [spoolActiveSubArea] : []);
  if (activeSubs.length === 1) {
    labels.push(spoolSubAreaDisplayName(activeSubs[0], spoolDb, spoolActiveSector));
  } else if (activeSubs.length > 1) {
    labels.push(`${activeSubs.length} subáreas`);
  }
  if (spoolSearchTerm.trim()) labels.push(`Busca: "${spoolSearchTerm.trim()}"`);
  return labels.length ? labels.join(' · ') : 'Todos os tipos';
}

/* ==========================================================================
   FUNÇÃO CENTRAL DE FILTRAGEM (spoolFilterList)
   ========================================================================== */
function spoolFilterList(sourceList) {
  const targetDate = spoolSelectedDate || getLocalDateStr();

  const filtered = sourceList.filter(s => {
    // 1. Filtro por Setor
    if (spoolActiveSector !== 'all' && s.area !== spoolActiveSector) {
      return false;
    }

    // 1.1 Filtro por Subtipo de Área (Árvore Hierárquica)
    if (spoolActiveSubArea !== 'all') {
      const sSub = spoolCanonicalSubArea(s.subArea, s.area);
      const targetSub = spoolCanonicalSubArea(spoolActiveSubArea, spoolActiveSector);
      if (sSub !== targetSub) {
        return false;
      }
    }

    // 2. Filtro por Data Hall (DH) com normalização
    if (spoolActiveDh !== 'ALL') {
      if (normalizeDh(s.dh) !== normalizeDh(spoolActiveDh)) {
        return false;
      }
    }

    if (spoolMultiFilters.dh.length && !spoolMultiFilters.dh.some(dh => normalizeDh(s.dh) === normalizeDh(dh))) return false;
    if (spoolMultiFilters.sector.length && !spoolMultiFilters.sector.includes(s.area)) return false;
    if (spoolMultiFilters.subarea.length && !spoolMultiFilters.subarea.some(subarea =>
      spoolCanonicalSubArea(s.subArea, s.area) === spoolCanonicalSubArea(subarea, s.area)
    )) return false;
    if (spoolMultiFilters.type.length && !spoolMultiFilters.type.includes(s.type)) return false;
    if (spoolMultiFilters.diameter.length && !spoolMultiFilters.diameter.includes(s.diameter)) return false;

    // 3. Filtro Ativo por Data (permite filtrar qualquer dia selecionado)
    if (spoolDateFilterMode !== 'all') {
      const isInstOnDate = s.status === 'installed' && (s.installedDate === targetDate || (s.installedAt && formatSpoolLocalDate(s.installedAt) === targetDate));
      const isRecOnDate = (s.status === 'received' || s.status === 'installed') && (s.receivedDate === targetDate || (s.receivedAt && formatSpoolLocalDate(s.receivedAt) === targetDate));
      const isRejOnDate = s.status === 'rejected' && (s.rejectedDate === targetDate || (s.rejectedAt && formatSpoolLocalDate(s.rejectedAt) === targetDate));
      const isReturnedOnDate = s.status === 'returned' && (s.returnedDate === targetDate || (s.returnedAt && formatSpoolLocalDate(s.returnedAt) === targetDate));

      if (spoolDateFilterMode === 'installed' && !isInstOnDate) return false;
      if (spoolDateFilterMode === 'received' && !isRecOnDate) return false;
      if (spoolDateFilterMode === 'rejected' && !isRejOnDate) return false;
      if (spoolDateFilterMode === 'returned' && !isReturnedOnDate) return false;
      if (spoolDateFilterMode === 'activity' && !isInstOnDate && !isRecOnDate && !isRejOnDate && !isReturnedOnDate) return false;
    }

    // 4. Filtro pela situacao atual. O recorte por dia fica exclusivamente no
    // bloco "Movimentacao por dia", evitando duas maneiras de fazer a mesma coisa.
    if (!spoolMatchesStatus(s.status, s)) return false;

    // 5. Filtro por Tipo / Classificação
    if (spoolTypeFilter !== 'all' && s.type !== spoolTypeFilter) {
      return false;
    }

    // 6. Filtro por Diâmetro
    if (spoolDiameterFilter !== 'all' && s.diameter !== spoolDiameterFilter) {
      return false;
    }

    // 7. Abas Rápidas / Botões de Fechamento
    if (spoolListFilter === 'straight' && s.type !== 'straight') return false;
    if (spoolListFilter === 'valve' && s.type !== 'valve') return false;
    if (spoolListFilter === 'branch' && s.type !== 'branch') return false;
    if (spoolListFilter === 'pending' && s.status !== 'not-started') return false;
    if (spoolListFilter === 'rejected' && s.status !== 'rejected') return false;
    if (spoolListFilter === 'returned' && s.status !== 'returned') return false;
    if (spoolListFilter === 'installed_today') {
      const isInst = s.status === 'installed' && (s.installedDate === targetDate || (s.installedAt && formatSpoolLocalDate(s.installedAt) === targetDate));
      if (!isInst) return false;
    }
    if (spoolListFilter === 'received_today') {
      const isRec = (s.status === 'received' || s.status === 'installed') && (s.receivedDate === targetDate || (s.receivedAt && formatSpoolLocalDate(s.receivedAt) === targetDate));
      if (!isRec) return false;
    }

    // 8. Busca Textual por Tag, Parte, DH, Setor, Subárea, Diâmetro ou Observações
    if (!spoolMatchesSearchTerm(s)) return false;

    return true;
  });

  return spoolSortList(filtered);
}

// Ação rápida: se a tela estiver zerada por filtro, abre tudo para mostrar os spools
function spoolShowAllMySpools() {
  spoolActiveSector = 'all';
  spoolActiveSubArea = 'all';
  spoolActiveDh = 'ALL';
  spoolStatusFilter = [];
  spoolMultiFilters = { dh: [], sector: [], subarea: [], type: [], diameter: [] };
  spoolTypeFilter = 'all';
  spoolDiameterFilter = 'all';
  spoolListFilter = 'all';
  spoolDateFilterMode = 'all';
  spoolSearchTerm = '';
  localStorage.setItem('obraflow_spool_active_sector', 'all');
  localStorage.setItem('obraflow_spool_active_subarea', 'all');
  localStorage.setItem('obraflow_spool_active_dh', 'ALL');
  renderSpools();
  toast('Mostrando todos os spools cadastrados!');
}

function spoolRenderKindFilter() {
  return `
    <div class="spool-kind-filter" aria-label="Filtrar controle por tipo">
      <div>
        <strong>FILTRAR POR TIPO</strong>
        <small>Spools, suportes e planta 3D compartilham os mesmos setores e Data Halls.</small>
      </div>
      <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
        <select id="spoolKindFilterSelect" class="spool-filter-select" onchange="spoolSelectControlView(this.value)">
          <option value="spools" ${spoolControlView === 'spools' ? 'selected' : ''}>🧵 Spools (${spoolDb.length})</option>
          <option value="supports" ${spoolControlView === 'supports' ? 'selected' : ''}>🧰 Suportes (${spoolSupportDb.length})</option>
          <option value="planta3d" ${spoolControlView === 'planta3d' ? 'selected' : ''}>📐 Projetos 2D & 3D (Fiel ao Projeto)</option>
        </select>
        ${spoolControlView !== 'planta3d'
      ? `<button type="button" class="button button-dark compact" onclick="spoolSelectControlView('planta3d')" title="Abrir plantas 2D vetoriais fiéis ao projeto com TAGs clicáveis, cadernos e 3D">📐 Projetos 2D / 3D</button>`
      : `<button type="button" class="button button-outline compact" onclick="spoolSelectControlView('spools')">🧵 Voltar para Lista</button>`}
      </div>
    </div>
  `;
}

function spoolSelectControlView(view) {
  if (!['spools', 'supports', 'planta3d'].includes(view)) return;
  if (spoolControlView === 'planta3d' && view !== 'planta3d') {
    if (window.ProjetosVistas) window.ProjetosVistas.unmount();
    if (window.Planta3D) window.Planta3D.unmount();
  }
  spoolControlView = view;
  localStorage.setItem('obraflow_spool_control_view', view);
  spoolSelectedIds.clear();
  spoolMultiSelectMode = false;
  renderSpools();
}

function spoolAssetStatusMeta(status, kind = 'support') {
  const installedLabel = kind === 'iso' ? 'Liberado' : 'Instalado';
  const map = {
    'not-started': { label: 'Pendente', icon: '⚪', color: '#475569', bg: '#f1f5f9', border: '#cbd5e1' },
    received: { label: 'Recebido', icon: '🟡', color: '#b45309', bg: '#fef3c7', border: '#f59e0b' },
    installed: { label: installedLabel, icon: '🟢', color: '#047857', bg: '#dcfce7', border: '#86efac' },
    rejected: { label: 'Reprovado', icon: '🔴', color: '#b91c1c', bg: '#fee2e2', border: '#fca5a5' },
    returned: { label: 'Devolvido', icon: '↩️', color: '#9a3412', bg: '#ffedd5', border: '#fdba74' }
  };
  return map[status] || map['not-started'];
}

function spoolSupportBaseCode(number) {
  return String(number || '').replace(/\s*#\d+$/, '').trim().toUpperCase();
}

function spoolSupportSourceCode(item) {
  if (!item) return '';
  if (item.cadernoCode) return String(item.cadernoCode).trim();
  const hay = `${item.sectorName || ''} ${item.notes || ''}`;
  const m = hay.match(/\b((?:DF|DE)-SUP-[A-Z0-9.-]+)\b/i);
  return m ? m[1].toUpperCase() : '';
}

function spoolClassifySupportLocation(rawAmbiente = '', docCode = '', fallbackArea = '') {
  const cleanAmb = String(rawAmbiente || '')
    .replace(/\s*\((?:DF|DE)-SUP-[^)]+\)\s*/gi, '')
    .replace(/\b(?:Enviado pelo usu[áa]rio|Projeto de Suportes|Prancha de Suportes|Caderno de Suportes)\b/gi, '')
    .replace(/^[\s·\-]+|[\s·\-]+$/g, '')
    .trim();

  const matchSector = (txt) => {
    const low = String(txt || '').toLowerCase();
    if (!low) return null;
    // Testa FW B antes de regex genérica e usa cleanAmb primeiro para não ser contaminado por títulos "FanWall A, B e PDU"
    const hasFwA = /fan\s*wall[^b,]*?(?:0?\d)?a\b|\bfw[\s_-]*0?\d?a\b|11\s*-\s*fan\s*wall\s*0?4a|1151\s*-\s*fanwall/.test(low);
    const hasFwB = /fan\s*wall[^a,]*?(?:0?\d)?b\b|\bfw[\s_-]*0?\d?b\b|12\s*-\s*fan\s*wall\s*0?4b|1152\s*-\s*fanwall|corridor\s*side\s*b/.test(low);
    if (hasFwB && !hasFwA) return { area: 'fw-b', sectorName: 'Corredor FW B' };
    if (hasFwA && !hasFwB) return { area: 'fw-a', sectorName: 'Corredor FW A' };
    if (/corredor\s*ger\.?|gerador/.test(low)) return { area: 'gerador', sectorName: 'Corredor Gerador' };
    if (/\bpdu\b/.test(low)) return { area: 'corredor-pdu', sectorName: 'Corredor PDU' };
    if (/\brmu\b|trafo/.test(low)) return { area: 'rmus', sectorName: 'Salas RMUs' };
    if (/mvsg|\bidf\b|riser|\bsub[\s._-]*[0-9z]|\bsle\b|el[eé]tric/.test(low)) return { area: 'eletricas', sectorName: 'Salas Elétricas' };
    if (/cobertura|3\.0\d|anel|shaft/.test(low)) return { area: 'cag', sectorName: 'CAG' };
    if (/supercore/.test(low)) return { area: 'supercore', sectorName: 'SUPERCORE' };
    if (/\bcag\b|chiller|gelada/.test(low)) return { area: 'cag', sectorName: 'CAG' };
    if (/0803-1\.0/.test(low)) return { area: 'gerador', sectorName: 'Corredor Gerador' };
    if (/0804-1\.0|fan\s*wall/.test(low)) return { area: 'fw-a', sectorName: 'Corredor FW A' };
    return null;
  };

  // 1) Prioriza o ambiente específico (ex.: "12 - FAN WALL 04B", "PDU 04") sem contaminação do título do caderno
  const resolved = matchSector(cleanAmb)
    || matchSector(docCode)
    || matchSector(fallbackArea)
    || { area: 'cag', sectorName: 'CAG' };

  let subArea = cleanAmb;
  if (!subArea && docCode) {
    subArea = /3\.0\d/.test(docCode) ? `Cobertura (${docCode})` : `Térreo (${docCode})`;
  }
  return { area: resolved.area, sectorName: resolved.sectorName, subArea };
}

function spoolPurgeGhostSupports(list) {
  if (!Array.isArray(list) || !list.length) return [];
  // Mapeia códigos de suporte de 4 dígitos existentes por DH e por (DH + caderno + página)
  const parentsByDh = new Map();
  const parentsByPage = new Map();
  const countByDhCode = new Map();

  for (const item of list) {
    if (!item || !item.number) continue;
    const dh = normalizeDh(item.dh);
    const code = spoolSupportBaseCode(item.number);
    if (!code) continue;
    const dhCodeKey = `${dh}|${code}`;
    countByDhCode.set(dhCodeKey, (countByDhCode.get(dhCodeKey) || 0) + 1);
    if (/^[A-Z]{2,3}-\d{4}$/.test(code)) {
      if (!parentsByDh.has(dh)) parentsByDh.set(dh, new Set());
      parentsByDh.get(dh).add(code);
      const src = spoolSupportSourceCode(item);
      if (src && item.cadernoPage) {
        const pKey = `${dh}|${src}|${item.cadernoPage}`;
        if (!parentsByPage.has(pKey)) parentsByPage.set(pKey, new Set());
        parentsByPage.get(pKey).add(code);
      }
    }
  }

  return list.filter(item => {
    if (!item || !item.number) return false;
    // Nunca remove registros já movimentados pelo usuário
    if (item.status && item.status !== 'not-started') return true;
    // Só avalia itens unitários (assinatura de falso positivo do parser compactado)
    if (/#\d+$/.test(String(item.number).trim())) return true;

    const dh = normalizeDh(item.dh);
    const code = spoolSupportBaseCode(item.number);
    if ((countByDhCode.get(`${dh}|${code}`) || 0) > 1) return true;

    const m = code.match(/^([A-Z]{2,3}-\d{4})([0-9][A-Z]?|[A-Z])$/);
    if (!m) return true;
    const parentCode = m[1];
    const suffix = m[2];

    const dhParents = parentsByDh.get(dh);
    if (!dhParents || !dhParents.has(parentCode)) return true;

    const src = spoolSupportSourceCode(item);
    const samePageParents = (src && item.cadernoPage)
      ? parentsByPage.get(`${dh}|${src}|${item.cadernoPage}`)
      : null;
    const sharesPageWithParent = Boolean(samePageParents && samePageParents.has(parentCode));

    // Fantasmas gerados por texto colado nunca casam na tabela SETOR|AMBIENTE|TAG|QTDE,
    // então suas notas não têm ambiente entre "Tipo CODE" e "· Pág."
    const isAutoNoteWithoutEnv = !item.notes || /^Tipo\s+[A-Z0-9-]+\s*·\s*Pág\./i.test(String(item.notes).trim());
    // Qualquer dígito extra após 4 dígitos (ex.: ST-0017 + 4 -> ST-00174, ST-0003 + 1S -> ST-00031S)
    // ou sufixos S/V/N (SUPORTE/VISTA/NOTA colados)
    if ((/^[0-9]/.test(suffix) || suffix === 'S' || suffix === 'V' || suffix === 'N') && isAutoNoteWithoutEnv) {
      return false;
    }
    if (sharesPageWithParent && isAutoNoteWithoutEnv) {
      return false;
    }
    return true;
  });
}

function spoolDeduplicateSupports(list) {
  const mergePair = (prev, item) => {
    const prevHasStatus = prev.status && prev.status !== 'not-started';
    const currHasStatus = item.status && item.status !== 'not-started';
    const prevTs = spoolRecordTimestamp(prev);
    const currTs = spoolRecordTimestamp(item);
    const preferCurr = (currHasStatus && !prevHasStatus)
      || (currHasStatus === prevHasStatus && currTs > prevTs)
      || (currHasStatus === prevHasStatus && currTs === prevTs && !!item.cadernoCode && !prev.cadernoCode);
    const winner = preferCurr ? item : prev;
    const loser = preferCurr ? prev : item;
    return {
      ...loser,
      ...winner,
      diameter: winner.diameter || loser.diameter || '',
      structure: winner.structure || loser.structure || '',
      fixation: winner.fixation || loser.fixation || '',
      heightNote: winner.heightNote || loser.heightNote || '',
      cadernoCode: winner.cadernoCode || loser.cadernoCode || '',
      cadernoPage: winner.cadernoPage || loser.cadernoPage || null,
      subArea: winner.subArea || loser.subArea || ''
    };
  };

  const map = new Map();
  (Array.isArray(list) ? list : []).forEach(item => {
    if (!item || !item.number) return;
    const key = `${normalizeDh(item.dh)}|${spoolTextKey(item.number)}`;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, item);
      return;
    }
    map.set(key, mergePair(prev, item));
  });

  // Se no mesmo DH existir "ST-XXXX" (sem #1) e "ST-XXXX #1", mescla em "ST-XXXX #1"
  // para eliminar duplicatas geradas entre prancha (ocorrência única) e caderno (múltiplas).
  for (const [key, item] of Array.from(map.entries())) {
    if (/#\d+$/.test(String(item.number || '').trim())) continue;
    const dh = normalizeDh(item.dh);
    const firstKey = `${dh}|${spoolTextKey(`${String(item.number).trim()} #1`)}`;
    if (map.has(firstKey)) {
      const merged = mergePair(map.get(firstKey), item);
      merged.number = map.get(firstKey).number;
      map.set(firstKey, merged);
      map.delete(key);
    }
  }

  return Array.from(map.values());
}

function spoolNormalizeSpoolsInPlace() {
  if (!Array.isArray(spoolDb) || !spoolDb.length) return false;
  let changed = false;
  for (const item of spoolDb) {
    if (!item || !item.number) continue;
    const rawAreaLower = String(item.area || '').trim().toLowerCase();
    const rawSectorName = String(item.sectorName || '').trim();
    const wasCoberturaOrAnel = rawAreaLower === 'cobertura' || /cobertura|anel\s*principal|3\.0\d|by\s*pass/.test(`${rawAreaLower} ${rawSectorName.toLowerCase()}`);
    const resolved = spoolResolveCanonicalSector(item.area, rawSectorName);
    if (!resolved.id) continue;

    let cleanSubArea = spoolSanitizeSubArea(item.subArea);
    if (wasCoberturaOrAnel && resolved.id === 'cag' && !cleanSubArea) {
      cleanSubArea = 'Anel Principal';
    }
    if (String(item.subArea || '') !== cleanSubArea) {
      item.subArea = cleanSubArea;
      changed = true;
    }
    if (item.area !== resolved.id) {
      item.area = resolved.id;
      changed = true;
    }
    if (resolved.isOfficial && item.sectorName !== resolved.name) {
      item.sectorName = resolved.name;
      changed = true;
    }
    if (item.type !== 'valve') {
      const forcedType = spoolResolveForcedTypeBySectorDiameter(item.area, item.diameter);
      if (forcedType && item.type !== forcedType) {
        item.type = forcedType;
        item.updatedAt = new Date().toISOString();
        changed = true;
      }
    }
    if (spoolIsAnelSupercore(item)) {
      if (item.area !== 'cag' || item.sectorName !== 'CAG' || item.subArea !== 'Anel Supercore') {
        item.area = 'cag';
        item.sectorName = 'CAG';
        item.subArea = 'Anel Supercore';
        item.updatedAt = new Date().toISOString();
        changed = true;
      }
    }
    const autoSub = spoolInferAutoSubArea(item);
    if (spoolIsRedundantSubArea(item.subArea)) {
      item.subArea = autoSub || '';
      item.updatedAt = new Date().toISOString();
      changed = true;
    } else if (autoSub && autoSub !== String(item.subArea || '')) {
      item.subArea = autoSub;
      item.updatedAt = new Date().toISOString();
      changed = true;
    }
  }
  const beforeCount = spoolDb.length;
  const cleaned = spoolDeduplicateList(spoolDb);
  if (cleaned.length !== beforeCount) {
    spoolDb = cleaned;
    changed = true;
  }
  if (changed) {
    spoolWriteLocalSplit(spoolDb, { skipChillerIdbWrite: !spoolChillersIdbReady });
  }
  return changed;
}

function spoolNormalizeSupportsInPlace() {
  if (!Array.isArray(spoolSupportDb) || !spoolSupportDb.length) return false;
  let changed = false;
  const officialIds = new Set(Object.keys(SPOOL_SECTORS));
  const beforeLen = spoolSupportDb.length;
  for (const item of spoolSupportDb) {
    if (!item || !item.number) continue;
    const srcCode = spoolSupportSourceCode(item);
    if (srcCode && !item.cadernoCode) {
      item.cadernoCode = srcCode;
      changed = true;
    }
    const isMisplacedCobertura = item.area === 'supercore'
      && /cobertura|3\.0\d/i.test(`${srcCode} ${item.subArea || ''} ${item.notes || ''}`)
      && !/supercore/i.test(`${item.subArea || ''} ${item.notes || ''}`);
    const isMisplacedFwOrPdu = item.area === 'fw-a'
      && /(?:fan\s*wall\s*0?\d*b\b|\bfw[\s_-]*0?\d?b\b|12\s*-\s*fan\s*wall|\bpdu\b)/i.test(String(item.subArea || ''));
    const needsFix = isMisplacedCobertura || isMisplacedFwOrPdu
      || !officialIds.has(item.area)
      || /enviado pelo usu|projeto de suportes|prancha de suportes|caderno de suportes|\(df-sup|\(de-sup/i.test(String(item.sectorName || ''))
      || (!item.subArea && (item.sectorName || srcCode));
    if (needsFix) {
      const rawAmb = item.subArea || item.sectorName || '';
      const classified = spoolClassifySupportLocation(rawAmb, srcCode, item.notes || '');
      if (item.area !== classified.area || item.sectorName !== classified.sectorName || (!item.subArea && classified.subArea)) {
        item.area = classified.area;
        item.sectorName = classified.sectorName;
        if (!item.subArea && classified.subArea) item.subArea = classified.subArea;
        changed = true;
      }
    }
    // Alinha setor canônico (ex.: 'cobertura' -> 'cag') para bater com o dropdown "Setor da Obra" e com Spools
    if (item.area === 'cobertura') {
      if (!item.subArea) item.subArea = 'Cobertura';
      item.area = 'cag';
      item.sectorName = 'CAG';
      changed = true;
    }
  }
  const deduped = spoolDeduplicateSupports(spoolSupportDb);
  const cleaned = spoolPurgeGhostSupports(deduped);
  const removedCount = beforeLen - cleaned.length;
  if (cleaned.length !== beforeLen) {
    spoolSupportDb = cleaned;
    changed = true;
  }
  if (removedCount > 0) {
    // Persiste e sincroniza a exclusão de fantasmas/duplicatas com o servidor para não retornarem no próximo pull
    spoolSaveAuxiliary();
  } else if (changed) {
    try { localStorage.setItem(SPOOL_SUPPORT_STORE_KEY, JSON.stringify(spoolSupportDb)); } catch (_) { }
  }
  return changed;
}

function spoolRenderAuxiliaryControl(app, kind) {
  const isSupport = kind === 'support';
  if (isSupport) spoolNormalizeSupportsInPlace();
  const source = isSupport ? spoolSupportDb : spoolIsoDb;
  const singular = isSupport ? 'Suporte' : 'Isométrico';
  const plural = isSupport ? 'Suportes' : 'Isométricos';

  // Opções dinâmicas de filtro extraídas exclusivamente da lista de suportes/isométricos
  const dhCounts = new Map();
  source.forEach(item => {
    const dh = normalizeDh(item.dh);
    dhCounts.set(dh, (dhCounts.get(dh) || 0) + 1);
  });

  const byDh = source.filter(item => spoolActiveDh === 'ALL' || normalizeDh(item.dh) === normalizeDh(spoolActiveDh));

  const availableSectors = spoolGetAvailableSectors(byDh);
  if (spoolActiveSector !== 'all' && !availableSectors.some(sector => sector.id === spoolActiveSector)) {
    spoolActiveSector = 'all';
    spoolActiveSubArea = 'all';
    localStorage.setItem('obraflow_spool_active_sector', 'all');
    localStorage.setItem('obraflow_spool_active_subarea', 'all');
  }

  const byDhSector = byDh.filter(item => spoolActiveSector === 'all' || item.area === spoolActiveSector);

  const subAreaMap = new Map();
  byDhSector.forEach(item => {
    const label = String(item.subArea || '').trim();
    if (!label) return;
    const key = spoolTextKey(label);
    if (!subAreaMap.has(key)) subAreaMap.set(key, { id: key, name: label, count: 0 });
    subAreaMap.get(key).count += 1;
  });
  const availableSubAreas = Array.from(subAreaMap.values()).sort((a, b) => spoolCollator.compare(a.name, b.name));
  const activeSubKey = spoolActiveSubArea === 'all' ? 'all' : spoolTextKey(spoolActiveSubArea);
  if (activeSubKey !== 'all' && !subAreaMap.has(activeSubKey)) {
    spoolActiveSubArea = 'all';
    localStorage.setItem('obraflow_spool_active_subarea', 'all');
  }

  const byLocation = byDhSector.filter(item =>
    spoolActiveSubArea === 'all' || spoolTextKey(item.subArea) === spoolTextKey(spoolActiveSubArea)
  );

  const sourceDocMap = new Map();
  byLocation.forEach(item => {
    const code = spoolSupportSourceCode(item);
    if (!code) return;
    sourceDocMap.set(code, (sourceDocMap.get(code) || 0) + 1);
  });
  const availableSources = Array.from(sourceDocMap.entries()).sort((a, b) => spoolCollator.compare(a[0], b[0]));
  if (spoolAuxSourceFilter !== 'all' && !sourceDocMap.has(spoolAuxSourceFilter)) {
    spoolAuxSourceFilter = 'all';
  }

  const bySource = byLocation.filter(item =>
    spoolAuxSourceFilter === 'all' || spoolSupportSourceCode(item) === spoolAuxSourceFilter
  );

  const baseCodeMap = new Map();
  bySource.forEach(item => {
    const code = spoolSupportBaseCode(item.number);
    if (!code) return;
    baseCodeMap.set(code, (baseCodeMap.get(code) || 0) + 1);
  });
  const availableTypes = Array.from(baseCodeMap.entries()).sort((a, b) => spoolCollator.compare(a[0], b[0]));
  if (spoolAuxTypeFilter !== 'all' && !baseCodeMap.has(spoolAuxTypeFilter)) {
    spoolAuxTypeFilter = 'all';
  }

  const locationItems = bySource.filter(item =>
    spoolAuxTypeFilter === 'all' || spoolSupportBaseCode(item.number) === spoolAuxTypeFilter
  );

  const filtered = locationItems
    .filter(item => spoolAuxStatusFilter === 'all' || item.status === spoolAuxStatusFilter)
    .filter(item => {
      const term = spoolAuxSearchTerm.trim().toLowerCase();
      if (!term) return true;
      return [
        item.number, item.dh, item.sectorName, item.subArea,
        item.diameter, item.structure, item.fixation, item.cadernoCode,
        item.notes, item.statusReason, item.supportType
      ].some(value => String(value || '').toLowerCase().includes(term));
    })
    .sort((a, b) => spoolCollator.compare(String(a.number), String(b.number)));

  const totals = ['not-started', 'received', 'installed', 'rejected', 'returned']
    .reduce((acc, status) => ({ ...acc, [status]: locationItems.filter(item => item.status === status).length }), {});

  // Limpa seleção de itens que saíram do filtro atual
  const filteredIdSet = new Set(filtered.map(it => it.id));
  spoolAuxSelectedIds = new Set(Array.from(spoolAuxSelectedIds).filter(id => filteredIdSet.has(id)));

  // Paginação
  const pageSize = spoolAuxPageSize === -1 ? Math.max(1, filtered.length) : spoolAuxPageSize;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  spoolAuxPage = Math.min(Math.max(1, spoolAuxPage), totalPages);
  const startIdx = (spoolAuxPage - 1) * pageSize;
  const pageItems = filtered.slice(startIdx, startIdx + pageSize);
  const allPageSelected = pageItems.length > 0 && pageItems.every(it => spoolAuxSelectedIds.has(it.id));
  const selectedCount = spoolAuxSelectedIds.size;

  const activeFilterCount = [
    spoolActiveDh !== 'ALL',
    spoolActiveSector !== 'all',
    spoolActiveSubArea !== 'all',
    spoolAuxSourceFilter !== 'all',
    spoolAuxTypeFilter !== 'all',
    spoolAuxStatusFilter !== 'all',
    !!spoolAuxSearchTerm.trim()
  ].filter(Boolean).length;

  app.innerHTML = `
    ${pageHeader(
    'Controle Operacional de Spools e Suportes',
    'Filtre por DH, Setor, Ambiente, Código do Suporte ou Caderno e marque individualmente ou em lote.',
    'MÓDULO DE REFRIGERAÇÃO & TUBULAÇÃO',
    `<span id="spoolSyncBadge" class="spool-sync-badge">${icon('clock')} ${isSupport && spoolAutoImportingSupports ? '⏳ Lendo cadernos de suportes…' : `Online · ${source.length} ${plural.toLowerCase()}`}</span>
       ${isSupport ? `<button id="spoolReconcileSupportsBtn" class="button button-outline" onclick="spoolReconcileSupportsWithProjects()" title="Remove suportes pendentes excedentes/duplicados comparando com as pranchas e cadernos (preserva todos os instalados e recebidos)">🧹 Reconciliar Qtd.</button>
       <button type="button" class="button button-dark" onclick="spoolOpenSupportReportModal()" title="Extrair relatório de suportes em PDF, Excel ou WhatsApp">🖨️ Relatório PDF</button>
       <button type="button" class="button button-green" onclick="spoolExportSupportDetailedExcel('filtered')" title="Baixar planilha Excel (.xlsx) completa com 3 abas (Resumo, Tipos e Lista)">📥 Excel</button>
       <button type="button" class="button button-outline" onclick="spoolCopySupportWhatsAppReport('filtered')" title="Copiar resumo de suportes para WhatsApp">📋 WhatsApp</button>` : ''}
       <button id="spoolForceSyncButton" class="button button-outline" onclick="spoolForceSyncNow()" title="Buscar agora as alterações feitas em outros aparelhos">🔄 Atualizar agora</button>
       <button class="button button-green" onclick="spoolOpenAssetModal('${kind}')">${icon('plus')} Novo ${singular}</button>`
  )}

    ${spoolRenderKindFilter()}

    <div class="spool-aux-kpis">
      ${['not-started', 'received', 'installed', 'rejected', 'returned'].map(status => {
    const meta = spoolAssetStatusMeta(status, kind);
    const isActive = spoolAuxStatusFilter === status;
    return `<button type="button" class="spool-aux-kpi ${isActive ? 'active' : ''}" onclick="spoolSetAuxStatusFilter('${isActive ? 'all' : status}')" title="Clique para filtrar por ${meta.label}" style="--asset-color:${meta.color}; --asset-bg:${meta.bg}; --asset-border:${meta.border};">
          <span>${meta.icon} ${meta.label}</span><strong>${totals[status]}</strong>
        </button>`;
  }).join('')}
    </div>

    <div class="spool-filters-bar" aria-label="Filtros de ${plural}">
      <div class="spool-filter-group">
        <label class="spool-filter-label" for="spoolAuxDhSelect">Data Hall (DH):</label>
        <select id="spoolAuxDhSelect" class="spool-filter-select" onchange="spoolSetAuxDh(this.value)">
          <option value="ALL" ${spoolActiveDh === 'ALL' ? 'selected' : ''}>Todos os DHs (${source.length})</option>
          ${Array.from({ length: 10 }, (_, index) => {
    const dh = `DH ${String(index + 1).padStart(2, '0')}`;
    const c = dhCounts.get(dh) || 0;
    return `<option value="${dh}" ${normalizeDh(spoolActiveDh) === dh && spoolActiveDh !== 'ALL' ? 'selected' : ''}>${dh} (${c})</option>`;
  }).join('')}
        </select>
      </div>

      <div class="spool-filter-group">
        <label class="spool-filter-label" for="spoolAuxSectorSelect">Setor da Obra:</label>
        <select id="spoolAuxSectorSelect" class="spool-filter-select" onchange="spoolSetAuxSector(this.value)">
          <option value="all" ${spoolActiveSector === 'all' ? 'selected' : ''}>Todos os Setores (${byDh.length})</option>
          ${availableSectors.map(sec => {
    const c = byDh.filter(it => it.area === sec.id).length;
    return `<option value="${esc(sec.id)}" ${spoolActiveSector === sec.id ? 'selected' : ''}>${sec.icon} ${esc(sec.name)} (${c})</option>`;
  }).join('')}
        </select>
      </div>

      ${availableSubAreas.length ? `
        <div class="spool-filter-group">
          <label class="spool-filter-label" for="spoolAuxSubAreaSelect">Ambiente / Subárea:</label>
          <select id="spoolAuxSubAreaSelect" class="spool-filter-select" onchange="spoolSetAuxSubArea(this.value)">
            <option value="all" ${spoolActiveSubArea === 'all' ? 'selected' : ''}>Todos os Ambientes (${byDhSector.length})</option>
            ${availableSubAreas.map(sub => `<option value="${esc(sub.name)}" ${spoolTextKey(spoolActiveSubArea) === sub.id ? 'selected' : ''}>${esc(sub.name)} (${sub.count})</option>`).join('')}
          </select>
        </div>
      ` : ''}

      ${isSupport && availableTypes.length ? `
        <div class="spool-filter-group">
          <label class="spool-filter-label" for="spoolAuxTypeSelect">Código (Tipo):</label>
          <select id="spoolAuxTypeSelect" class="spool-filter-select" onchange="spoolSetAuxTypeFilter(this.value)">
            <option value="all" ${spoolAuxTypeFilter === 'all' ? 'selected' : ''}>Todos os Códigos (${availableTypes.length} tipos)</option>
            ${availableTypes.map(([code, count]) => `<option value="${esc(code)}" ${spoolAuxTypeFilter === code ? 'selected' : ''}>${esc(code)} (${count} un.)</option>`).join('')}
          </select>
        </div>
      ` : ''}

      ${isSupport && availableSources.length ? `
        <div class="spool-filter-group">
          <label class="spool-filter-label" for="spoolAuxSourceSelect">Caderno / Prancha:</label>
          <select id="spoolAuxSourceSelect" class="spool-filter-select" onchange="spoolSetAuxSourceFilter(this.value)">
            <option value="all" ${spoolAuxSourceFilter === 'all' ? 'selected' : ''}>Todos os Cadernos (${availableSources.length})</option>
            ${availableSources.map(([code, count]) => `<option value="${esc(code)}" ${spoolAuxSourceFilter === code ? 'selected' : ''}>${esc(code)} (${count})</option>`).join('')}
          </select>
        </div>
      ` : ''}

      <div class="spool-filter-group">
        <label class="spool-filter-label" for="spoolAuxStatusSelect">Status:</label>
        <select id="spoolAuxStatusSelect" class="spool-filter-select" onchange="spoolSetAuxStatusFilter(this.value)">
          <option value="all" ${spoolAuxStatusFilter === 'all' ? 'selected' : ''}>Todos os status (${locationItems.length})</option>
          ${['not-started', 'received', 'installed', 'rejected', 'returned'].map(status => {
    const meta = spoolAssetStatusMeta(status, kind);
    return `<option value="${status}" ${spoolAuxStatusFilter === status ? 'selected' : ''}>${meta.icon} ${meta.label} (${totals[status]})</option>`;
  }).join('')}
        </select>
      </div>
    </div>

    ${isSupport && byDh.length ? spoolRenderSupportSectorSummary(byDh, availableSectors) : ''}

    <section class="panel spool-aux-panel">
      <div class="spool-aux-toolbar">
        <div class="search-box spool-aux-search">
          ${icon('search')}
          <input id="spoolAuxSearchInput" type="search" value="${esc(spoolAuxSearchTerm)}" placeholder="Buscar ST-0011, ambiente, Ø tubo, Viga U, caderno…" onkeydown="if(event.key === 'Enter'){ event.preventDefault(); spoolSetAuxSearch(this.value); }">
          <button type="button" class="button button-outline compact" onclick="spoolSetAuxSearch(document.getElementById('spoolAuxSearchInput').value)">Buscar</button>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${filtered.length ? `<button type="button" class="button button-outline compact" onclick="spoolAuxSelectAllFiltered()" title="Selecionar todos os itens exibidos pelo filtro atual">☑️ Selecionar filtrados (${filtered.length})</button>` : ''}
          ${activeFilterCount ? `<button type="button" class="button button-outline compact" onclick="spoolClearAuxFilters()">✕ Limpar filtros (${activeFilterCount})</button>` : ''}
          ${locationItems.length ? `<button type="button" class="button compact spool-protected-delete-button" onclick="spoolClearSupportsInCurrentLocation()" title="Exige a senha do usuário conectado">
            ${icon('trash')} Excluir local (${locationItems.length}) 🔒
          </button>` : ''}
        </div>
      </div>

      ${selectedCount > 0 ? `
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px 14px;margin:0 0 12px;border-radius:10px;background:#ecfdf5;border:1.5px solid #10b981;">
          <strong style="color:#065f46;font-size:13px;">☑️ ${selectedCount} ${selectedCount === 1 ? singular.toLowerCase() : plural.toLowerCase()} selecionado(s)</strong>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <button type="button" class="button button-green compact" onclick="spoolAuxBulkSetStatus('${kind}','installed')">🟢 Marcar Instalado (${selectedCount})</button>
            <button type="button" class="button button-outline compact" onclick="spoolAuxBulkSetStatus('${kind}','received')">🟡 Recebido</button>
            <button type="button" class="button button-outline compact" onclick="spoolAuxBulkSetStatus('${kind}','not-started')">⚪ Pendente</button>
            <button type="button" class="button button-outline compact" onclick="spoolAuxBulkSetStatus('${kind}','rejected')">🔴 Reprovar</button>
            <button type="button" class="button button-outline compact" onclick="spoolAuxBulkSetStatus('${kind}','returned')">↩️ Devolver</button>
            <button type="button" class="button button-outline compact" onclick="spoolAuxClearSelection()">✕ Desmarcar</button>
          </div>
        </div>
      ` : ''}

      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px;font-size:12px;color:#475569;font-weight:700;">
        <span>Exibindo ${filtered.length ? `${startIdx + 1}–${Math.min(startIdx + pageSize, filtered.length)} de ${filtered.length}` : '0'} ${plural.toLowerCase()}</span>
        ${totalPages > 1 || spoolAuxPageSize === -1 ? `
          <div style="display:flex;align-items:center;gap:6px;">
            <button type="button" class="button button-outline compact" ${spoolAuxPage <= 1 ? 'disabled' : ''} onclick="spoolSetAuxPage(${spoolAuxPage - 1})">◀ Anterior</button>
            <span>Pág. ${spoolAuxPage} / ${totalPages}</span>
            <button type="button" class="button button-outline compact" ${spoolAuxPage >= totalPages ? 'disabled' : ''} onclick="spoolSetAuxPage(${spoolAuxPage + 1})">Próxima ▶</button>
            <button type="button" class="button button-outline compact" onclick="spoolToggleAuxShowAll()">${spoolAuxPageSize === -1 ? 'Paginar (80)' : `Mostrar todos (${filtered.length})`}</button>
          </div>
        ` : ''}
      </div>

      <div class="table-wrap">
        <table class="data-table spool-aux-table">
          <thead><tr>
            <th style="width:34px;text-align:center;"><input type="checkbox" ${allPageSelected ? 'checked' : ''} onchange="spoolAuxTogglePageSelection(this.checked)" title="Selecionar todos desta página" aria-label="Selecionar todos desta página"></th>
            <th>NÚMERO</th>
            ${isSupport ? '<th>TIPO</th>' : ''}
            <th>DATA HALL</th><th>SETOR / AMBIENTE</th><th>STATUS</th><th>FICHA / OBSERVAÇÃO</th><th>MARCAR / AÇÕES</th>
          </tr></thead>
          <tbody>
            ${pageItems.length ? pageItems.map(item => {
    const meta = spoolAssetStatusMeta(item.status, kind);
    const isSel = spoolAuxSelectedIds.has(item.id);
    return `<tr style="${isSel ? 'background:#f0fdf4;' : ''}">
                <td style="text-align:center;"><input type="checkbox" ${isSel ? 'checked' : ''} onchange="spoolAuxToggleSelect('${item.id}', this.checked)" aria-label="Selecionar ${esc(item.number)}"></td>
                <td>
                  <strong class="spool-asset-number">${esc(item.number)}</strong>
                  ${isSupport && item.diameter ? `<small style="display:block;color:#0f766e;font-weight:700;">Tubo Ø ${esc(item.diameter)}</small>` : ''}
                </td>
                ${isSupport ? `<td><span class="spool-support-type ${item.supportType === 'movable' ? 'movable' : 'fixed'}">${item.supportType === 'movable' ? '↔️ Móvel' : '🔒 Fixo'}</span></td>` : ''}
                <td><span class="spool-dh-inline">${esc(normalizeDh(item.dh))}</span></td>
                <td><strong>${esc(spoolSectorDisplayName(item))}</strong>${item.subArea ? `<small style="display:block;color:#475569;">${esc(item.subArea)}</small>` : ''}</td>
                <td><span class="spool-asset-status" style="color:${meta.color};background:${meta.bg};border-color:${meta.border};">${meta.icon} ${meta.label}</span>${item.statusDate ? `<small style="display:block;">${formatSpoolDateDisplay(item.statusDate)} · ${esc(item.statusBy || '')}</small>` : ''}</td>
                <td>${item.statusReason ? `<strong>${esc(item.statusReason)}</strong>` : ''}${item.notes ? `<small>${esc(item.notes)}</small>` : (!item.statusReason ? '<span style="color:#94a3b8;">—</span>' : '')}</td>
                <td><div class="spool-asset-actions">
                  ${isSupport ? `<button type="button" title="Abrir ficha deste suporte no caderno${item.cadernoPage ? ` (Pág. ${item.cadernoPage})` : ''}" onclick="window.ProjetosVistas?.openSupportInCaderno?.('${esc(item.number)}','${esc(normalizeDh(item.dh))}')">📑</button>` : ''}
                  <button type="button" title="Pendente" style="${item.status === 'not-started' ? 'outline:2px solid #64748b;background:#e2e8f0;' : ''}" onclick="spoolSetAssetStatus('${kind}','${item.id}','not-started')">⚪</button>
                  <button type="button" title="Recebido" style="${item.status === 'received' ? 'outline:2px solid #d97706;background:#fef3c7;' : ''}" onclick="spoolSetAssetStatus('${kind}','${item.id}','received')">🟡</button>
                  <button type="button" title="${isSupport ? 'Instalado' : 'Liberado'}" style="${item.status === 'installed' ? 'outline:2px solid #16a34a;background:#dcfce7;' : ''}" onclick="spoolSetAssetStatus('${kind}','${item.id}','installed')">🟢</button>
                  <button type="button" title="Reprovar com observação" style="${item.status === 'rejected' ? 'outline:2px solid #dc2626;background:#fee2e2;' : ''}" onclick="spoolSetAssetStatus('${kind}','${item.id}','rejected')">🔴</button>
                  <button type="button" title="Devolver com observação" style="${item.status === 'returned' ? 'outline:2px solid #ea580c;background:#ffedd5;' : ''}" onclick="spoolSetAssetStatus('${kind}','${item.id}','returned')">↩️</button>
                  <button type="button" title="Editar" onclick="spoolOpenAssetModal('${kind}','${item.id}')">✏️</button>
                  <button type="button" title="Excluir" onclick="spoolDeleteAsset('${kind}','${item.id}')">🗑️</button>
                </div></td>
              </tr>`;
  }).join('') : `<tr><td colspan="${isSupport ? 8 : 7}" class="spool-aux-empty">${isSupport && spoolAutoImportingSupports ? '⏳ Lendo cadernos e pranchas de suportes do projeto automaticamente…' : `Nenhum ${singular.toLowerCase()} encontrado para este filtro. <button type="button" class="button button-outline compact" onclick="spoolClearAuxFilters()">Limpar filtros</button> <button type="button" class="button button-green compact" onclick="spoolOpenAssetModal('${kind}')">Cadastrar novo</button>`}</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;

  if (isSupport && !spoolAutoSupportsSynced) {
    spoolEnsureProjectSupportsLoaded();
  }
}

function spoolSetAuxDh(dhName) {
  spoolActiveDh = dhName || 'ALL';
  spoolAuxPage = 1;
  localStorage.setItem('obraflow_spool_active_dh', spoolActiveDh);
  renderSpools();
}

function spoolSetAuxSector(sectorId) {
  spoolActiveSector = sectorId || 'all';
  spoolActiveSubArea = 'all';
  spoolAuxPage = 1;
  localStorage.setItem('obraflow_spool_active_sector', spoolActiveSector);
  localStorage.setItem('obraflow_spool_active_subarea', 'all');
  renderSpools();
}

function spoolSetAuxSubArea(subArea) {
  spoolActiveSubArea = subArea || 'all';
  spoolAuxPage = 1;
  localStorage.setItem('obraflow_spool_active_subarea', spoolActiveSubArea);
  renderSpools();
}

function spoolSetAuxTypeFilter(code) {
  spoolAuxTypeFilter = code || 'all';
  spoolAuxPage = 1;
  renderSpools();
}

function spoolSetAuxSourceFilter(code) {
  spoolAuxSourceFilter = code || 'all';
  spoolAuxPage = 1;
  renderSpools();
}

function spoolBuildSupportSectorSummary(items, availableSectors) {
  const sectorOrder = availableSectors && availableSectors.length
    ? availableSectors
    : spoolGetAvailableSectors(items);
  const sectorMap = new Map();
  sectorOrder.forEach(sec => {
    sectorMap.set(sec.id, {
      id: sec.id,
      name: sec.name,
      icon: sec.icon || '📍',
      total: 0,
      fixed: 0,
      movable: 0,
      installed: 0,
      received: 0,
      pending: 0,
      rejected: 0,
      returned: 0,
      typeMap: new Map()
    });
  });

  const globalTypeMap = new Map();
  let totalFixed = 0;
  let totalMovable = 0;
  let totalInstalled = 0;
  let totalPending = 0;
  let totalReceived = 0;
  let totalRejected = 0;
  let totalReturned = 0;

  items.forEach(item => {
    const secId = item.area || 'cobertura';
    if (!sectorMap.has(secId)) {
      sectorMap.set(secId, {
        id: secId,
        name: spoolSectorDisplayName(item) || secId,
        icon: '📍',
        total: 0,
        fixed: 0,
        movable: 0,
        installed: 0,
        received: 0,
        pending: 0,
        rejected: 0,
        returned: 0,
        typeMap: new Map()
      });
    }
    const sec = sectorMap.get(secId);
    const code = spoolSupportBaseCode(item.number) || 'SEM CÓDIGO';
    const isMovable = item.supportType === 'movable';
    const st = item.status || 'not-started';

    sec.total += 1;
    if (isMovable) { sec.movable += 1; totalMovable += 1; }
    else { sec.fixed += 1; totalFixed += 1; }
    if (st === 'installed') { sec.installed += 1; totalInstalled += 1; }
    else if (st === 'received') { sec.received += 1; totalReceived += 1; }
    else if (st === 'rejected') { sec.rejected += 1; totalRejected += 1; }
    else if (st === 'returned') { sec.returned += 1; totalReturned += 1; }
    else { sec.pending += 1; totalPending += 1; }

    if (!sec.typeMap.has(code)) {
      sec.typeMap.set(code, {
        code, total: 0, fixed: 0, movable: 0,
        installed: 0, received: 0, pending: 0, rejected: 0, returned: 0
      });
    }
    const stType = sec.typeMap.get(code);
    stType.total += 1;
    if (isMovable) stType.movable += 1; else stType.fixed += 1;
    if (st === 'installed') stType.installed += 1;
    else if (st === 'received') stType.received += 1;
    else if (st === 'rejected') stType.rejected += 1;
    else if (st === 'returned') stType.returned += 1;
    else stType.pending += 1;

    if (!globalTypeMap.has(code)) {
      globalTypeMap.set(code, {
        code, total: 0, fixed: 0, movable: 0,
        installed: 0, received: 0, pending: 0, rejected: 0, returned: 0,
        bySector: new Map()
      });
    }
    const gType = globalTypeMap.get(code);
    gType.total += 1;
    if (isMovable) gType.movable += 1; else gType.fixed += 1;
    if (st === 'installed') gType.installed += 1;
    else if (st === 'received') gType.received += 1;
    else if (st === 'rejected') gType.rejected += 1;
    else if (st === 'returned') gType.returned += 1;
    else gType.pending += 1;
    gType.bySector.set(secId, (gType.bySector.get(secId) || 0) + 1);
  });

  const sortTypes = (a, b) => {
    if (spoolSupSummarySort === 'code') return spoolCollator.compare(a.code, b.code);
    return (b.total - a.total) || spoolCollator.compare(a.code, b.code);
  };

  const sectors = Array.from(sectorMap.values())
    .filter(sec => sec.total > 0)
    .map(sec => ({
      ...sec,
      types: Array.from(sec.typeMap.values()).sort(sortTypes)
    }))
    .sort((a, b) => (b.total - a.total) || spoolCollator.compare(a.name, b.name));

  const allTypes = Array.from(globalTypeMap.values()).sort(sortTypes);

  return {
    sectors,
    allTypes,
    totals: {
      total: items.length,
      distinctTypes: allTypes.length,
      sectorCount: sectors.length,
      fixed: totalFixed,
      movable: totalMovable,
      installed: totalInstalled,
      pending: totalPending,
      received: totalReceived,
      rejected: totalRejected,
      returned: totalReturned
    }
  };
}

function spoolRenderSupportSectorSummary(byDh, availableSectors) {
  const statusFilter = spoolAuxStatusFilter || 'all';
  const statusMeta = statusFilter !== 'all' ? spoolAssetStatusMeta(statusFilter, 'support') : null;
  const summaryItems = statusFilter === 'all'
    ? byDh
    : byDh.filter(item => (item.status || 'not-started') === statusFilter);

  const sectorAllTotals = new Map();
  byDh.forEach(item => {
    const secId = item.area || 'cobertura';
    sectorAllTotals.set(secId, (sectorAllTotals.get(secId) || 0) + 1);
  });

  const summary = spoolBuildSupportSectorSummary(summaryItems, availableSectors);
  const { sectors, allTypes, totals } = summary;
  const dhLabel = spoolActiveDh === 'ALL' ? 'Todos os DHs' : normalizeDh(spoolActiveDh);
  const visibleSectors = spoolActiveSector === 'all'
    ? sectors
    : sectors.filter(sec => sec.id === spoolActiveSector);

  const renderSectorCard = (sec, isSingle) => {
    const isActiveSector = spoolActiveSector === sec.id;
    const secAllTotal = sectorAllTotals.get(sec.id) || sec.total;
    const pct = statusMeta
      ? (secAllTotal ? Math.round((sec.total / secAllTotal) * 100) : 0)
      : (sec.total ? Math.round((sec.installed / sec.total) * 100) : 0);
    return `
      <div class="spool-sup-sector-card ${isActiveSector ? 'active' : ''} ${isSingle ? 'single' : ''}">
        <div class="spool-sup-sector-card-head">
          <button type="button" class="spool-sup-sector-title-btn" onclick="spoolSetAuxSector('${isActiveSector ? 'all' : esc(sec.id)}')" title="${isActiveSector ? 'Mostrar todos os setores' : `Filtrar tabela por ${esc(sec.name)}`}">
            <span class="spool-sup-sector-name">${sec.icon} ${esc(sec.name)}</span>
            <span class="spool-sup-sector-meta">
              <strong>${sec.total} un.</strong>
              <span>${sec.types.length} ${sec.types.length === 1 ? 'tipo' : 'tipos'}</span>
            </span>
          </button>
          <div class="spool-sup-sector-substats">
            <span title="Suportes Fixos">🔒 ${sec.fixed}</span>
            ${sec.movable > 0 ? `<span title="Suportes Móveis">↔️ ${sec.movable}</span>` : ''}
            ${statusMeta
        ? `<span title="${esc(statusMeta.label)} neste setor" class="spool-sup-inst-tag" style="color:${statusMeta.color};background:${statusMeta.bg};border:1px solid ${statusMeta.border};">${statusMeta.icon} ${sec.total}/${secAllTotal} (${pct}%)</span>`
        : `<span title="Instalados neste setor" class="spool-sup-inst-tag">🟢 ${sec.installed}/${sec.total} (${pct}%)</span>`}
          </div>
        </div>
        <div class="spool-sup-type-list">
          ${sec.types.map(t => {
          const isChipActive = spoolActiveSector === sec.id && spoolAuxTypeFilter === t.code;
          const isCodeActive = spoolActiveSector === 'all' && spoolAuxTypeFilter === t.code;
          const classLabel = t.fixed && t.movable
            ? `Fixo: ${t.fixed} · Móvel: ${t.movable}`
            : (t.movable ? `Móvel (${t.movable})` : `Fixo (${t.fixed})`);
          const tip = statusMeta
            ? `${t.code} em ${sec.name} — ${t.total} un. com status ${statusMeta.label} (${classLabel})`
            : `${t.code} em ${sec.name} — ${t.total} un. (${classLabel}) · Pendente: ${t.pending} · Recebido: ${t.received} · Instalado: ${t.installed}`;
          return `
              <button type="button"
                class="spool-sup-type-chip ${isChipActive || isCodeActive ? 'active' : ''} ${t.movable && !t.fixed ? 'is-movable' : ''}"
                onclick="spoolSelectAuxSectorAndType('${esc(sec.id)}','${esc(t.code)}')"
                title="${esc(tip)}">
                <span class="spool-sup-type-code">${esc(t.code)}</span>
                ${t.movable > 0 ? `<span class="spool-sup-type-mov" aria-label="Móvel">${t.fixed > 0 ? '🔒↔️' : '↔️'}</span>` : ''}
                <strong class="spool-sup-type-qty">${t.total}</strong>
                ${!statusMeta && t.installed > 0 ? `<span class="spool-sup-type-done">${t.installed}✓</span>` : ''}
              </button>
            `;
        }).join('')}
        </div>
      </div>
    `;
  };

  const renderMatrix = () => `
    <div class="spool-sup-matrix-wrap">
      <table class="data-table spool-sup-matrix-table">
        <thead>
          <tr>
            <th class="sticky-col">CÓDIGO (TIPO)</th>
            <th>CLASS.</th>
            ${sectors.map(sec => `
              <th class="num-col ${spoolActiveSector === sec.id ? 'active-sec-col' : ''}">
                <button type="button" class="spool-sup-matrix-th-btn" onclick="spoolSetAuxSector('${spoolActiveSector === sec.id ? 'all' : esc(sec.id)}')" title="Filtrar setor ${esc(sec.name)}">
                  ${sec.icon} ${esc(sec.name)}
                </button>
              </th>
            `).join('')}
            <th class="num-col total-col">${statusMeta ? `TOTAL (${esc(statusMeta.label.toUpperCase())})` : 'TOTAL'}</th>
            ${statusMeta ? '' : '<th class="num-col">PEND.</th><th class="num-col">INSTAL.</th>'}
          </tr>
        </thead>
        <tbody>
          ${allTypes.map(t => {
    const classBadge = t.fixed && t.movable
      ? '<span class="spool-sup-class-pill mixed">Fixo/Móvel</span>'
      : (t.movable
        ? '<span class="spool-sup-class-pill movable">↔️ Móvel</span>'
        : '<span class="spool-sup-class-pill fixed">🔒 Fixo</span>');
    return `
              <tr class="${spoolAuxTypeFilter === t.code ? 'active-type-row' : ''}">
                <td class="sticky-col">
                  <button type="button" class="spool-sup-matrix-code-btn" onclick="spoolSetAuxTypeFilter('${spoolAuxTypeFilter === t.code ? 'all' : esc(t.code)}')" title="Filtrar todos os setores pelo código ${esc(t.code)}">
                    ${esc(t.code)}
                  </button>
                </td>
                <td>${classBadge}</td>
                ${sectors.map(sec => {
      const q = t.bySector.get(sec.id) || 0;
      const isActiveCell = spoolActiveSector === sec.id && spoolAuxTypeFilter === t.code;
      return `
                    <td class="num-col ${spoolActiveSector === sec.id ? 'active-sec-col' : ''}">
                      ${q > 0
          ? `<button type="button" class="spool-sup-matrix-cell-btn ${isActiveCell ? 'active' : ''}" onclick="spoolSelectAuxSectorAndType('${esc(sec.id)}','${esc(t.code)}')" title="Ver ${q} un. de ${esc(t.code)} em ${esc(sec.name)}${statusMeta ? ` (${esc(statusMeta.label)})` : ''}">${q}</button>`
          : '<span class="spool-sup-matrix-zero">—</span>'}
                    </td>
                  `;
    }).join('')}
                <td class="num-col total-col"><strong>${t.total}</strong></td>
                ${statusMeta ? '' : `
                  <td class="num-col">${t.pending > 0 ? `<strong>${t.pending}</strong>` : '<span class="spool-sup-matrix-zero">0</span>'}</td>
                  <td class="num-col">${t.installed > 0 ? `<span class="spool-sup-inst-tag">${t.installed}/${t.total}</span>` : '<span class="spool-sup-matrix-zero">0</span>'}</td>
                `}
              </tr>
            `;
  }).join('')}
        </tbody>
        <tfoot>
          <tr>
            <th class="sticky-col">TOTAL POR SETOR (${allTypes.length} ${allTypes.length === 1 ? 'tipo' : 'tipos'})</th>
            <th>🔒 ${totals.fixed}${totals.movable ? ` · ↔️ ${totals.movable}` : ''}</th>
            ${sectors.map(sec => `<th class="num-col ${spoolActiveSector === sec.id ? 'active-sec-col' : ''}">${sec.total}</th>`).join('')}
            <th class="num-col total-col">${totals.total}</th>
            ${statusMeta ? '' : `<th class="num-col">${totals.pending}</th><th class="num-col">${totals.installed}</th>`}
          </tr>
        </tfoot>
      </table>
    </div>
  `;

  const statusPct = byDh.length ? Math.round((totals.total / byDh.length) * 100) : 0;

  return `
    <section class="panel spool-sup-summary-panel" aria-label="Resumo de tipos de suportes por setor">
      <div class="spool-sup-summary-head">
        <div class="spool-sup-summary-title-wrap">
          <div class="spool-sup-summary-title-row">
            <strong>📊 Tipos de Suportes e Quantidades por Setor</strong>
            <span class="spool-sup-summary-badge">${esc(dhLabel)}${statusMeta ? ` · ${statusMeta.icon} ${esc(statusMeta.label)}` : ''} · ${totals.total} ${totals.total === 1 ? 'suporte' : 'suportes'} · ${totals.sectorCount} ${totals.sectorCount === 1 ? 'setor' : 'setores'} · ${totals.distinctTypes} ${totals.distinctTypes === 1 ? 'tipo' : 'tipos'}</span>
          </div>
          <div class="spool-sup-summary-pills">
            <span>🔒 Fixo: <strong>${totals.fixed}</strong></span>
            <span>↔️ Móvel: <strong>${totals.movable}</strong></span>
            ${statusMeta
      ? `<span style="color:${statusMeta.color};font-weight:700;">${statusMeta.icon} ${esc(statusMeta.label)}: <strong>${totals.total}/${byDh.length}</strong> (${statusPct}%)</span>`
      : `<span>⚪ Pendentes: <strong>${totals.pending}</strong></span><span>🟢 Instalados: <strong>${totals.installed}/${totals.total}</strong></span>`}
            <span class="spool-sup-summary-hint">Clique em qualquer código ou setor para filtrar a lista abaixo.</span>
          </div>
        </div>
        <div class="spool-sup-summary-controls">
          <div class="spool-sup-seg" role="group" aria-label="Modo de visualização do resumo">
            <button type="button" class="${spoolSupSummaryMode === 'sectors' ? 'active' : ''}" onclick="spoolSetSupSummaryMode('sectors')">Por Setor</button>
            <button type="button" class="${spoolSupSummaryMode === 'matrix' ? 'active' : ''}" onclick="spoolSetSupSummaryMode('matrix')">Tabela Matriz</button>
          </div>
          <button type="button" class="button button-outline compact" onclick="spoolToggleSupSummarySort()" title="Alternar ordenação dos códigos">
            ${spoolSupSummarySort === 'qty' ? '⇅ Maior Qtd' : '⇅ Código A–Z'}
          </button>
          <button type="button" class="button button-outline compact" onclick="spoolExportSupportSummaryExcel()" title="Baixar planilha Excel com tipos e quantidades por setor">
            📥 Excel
          </button>
          <button type="button" class="button button-outline compact" onclick="spoolToggleSupSummaryOpen()">
            ${spoolSupSummaryOpen ? '▾ Recolher' : '▸ Expandir'}
          </button>
        </div>
      </div>

      ${spoolSupSummaryOpen ? `
        <div class="spool-sup-summary-body">
          ${totals.total === 0 ? `
            <div style="padding:18px;text-align:center;color:#64748b;font-size:13px;font-weight:600;">
              Nenhum suporte encontrado${statusMeta ? ` com status "${esc(statusMeta.label)}"` : ''} neste filtro.
            </div>
          ` : (spoolSupSummaryMode === 'matrix' ? renderMatrix() : `
            ${sectors.length > 1 ? `
              <div class="spool-sup-sector-strip" aria-label="Atalho de setores">
                <button type="button" class="spool-sup-strip-btn ${spoolActiveSector === 'all' ? 'active' : ''}" onclick="spoolSetAuxSector('all')">
                  Todos os Setores <strong>${totals.total}</strong>
                </button>
                ${sectors.map(sec => `
                  <button type="button" class="spool-sup-strip-btn ${spoolActiveSector === sec.id ? 'active' : ''}" onclick="spoolSetAuxSector('${esc(sec.id)}')">
                    ${sec.icon} ${esc(sec.name)} <strong>${sec.total}</strong> <small>(${sec.types.length} ${sec.types.length === 1 ? 'tipo' : 'tipos'})</small>
                  </button>
                `).join('')}
              </div>
            ` : ''}
            <div class="spool-sup-sector-grid ${visibleSectors.length === 1 ? 'single-col' : ''}">
              ${visibleSectors.map(sec => renderSectorCard(sec, visibleSectors.length === 1)).join('')}
            </div>
          `)}
        </div>
      ` : ''}
    </section>
  `;
}

function spoolToggleSupSummaryOpen() {
  spoolSupSummaryOpen = !spoolSupSummaryOpen;
  localStorage.setItem('obraflow_sup_summary_open', String(spoolSupSummaryOpen));
  renderSpools();
}

function spoolSetSupSummaryMode(mode) {
  spoolSupSummaryMode = mode === 'matrix' ? 'matrix' : 'sectors';
  localStorage.setItem('obraflow_sup_summary_mode', spoolSupSummaryMode);
  if (!spoolSupSummaryOpen) {
    spoolSupSummaryOpen = true;
    localStorage.setItem('obraflow_sup_summary_open', 'true');
  }
  renderSpools();
}

function spoolToggleSupSummarySort() {
  spoolSupSummarySort = spoolSupSummarySort === 'qty' ? 'code' : 'qty';
  localStorage.setItem('obraflow_sup_summary_sort', spoolSupSummarySort);
  renderSpools();
}

function spoolSelectAuxSectorAndType(sectorId, code) {
  const alreadySelected = spoolActiveSector === sectorId && spoolAuxTypeFilter === code;
  if (alreadySelected) {
    spoolAuxTypeFilter = 'all';
  } else {
    spoolActiveSector = sectorId || 'all';
    spoolActiveSubArea = 'all';
    spoolAuxTypeFilter = code || 'all';
    localStorage.setItem('obraflow_spool_active_sector', spoolActiveSector);
    localStorage.setItem('obraflow_spool_active_subarea', 'all');
  }
  spoolAuxPage = 1;
  renderSpools();
}

function spoolExportSupportSummaryExcel() {
  const byDh = spoolSupportDb.filter(item => spoolActiveDh === 'ALL' || normalizeDh(item.dh) === normalizeDh(spoolActiveDh));
  const statusFilter = spoolAuxStatusFilter || 'all';
  const statusMeta = statusFilter !== 'all' ? spoolAssetStatusMeta(statusFilter, 'support') : null;
  const exportItems = statusFilter === 'all'
    ? byDh
    : byDh.filter(item => (item.status || 'not-started') === statusFilter);
  if (!exportItems.length) return toast('Não há suportes para exportar neste filtro.', true);
  const availableSectors = spoolGetAvailableSectors(exportItems);
  const summary = spoolBuildSupportSectorSummary(exportItems, availableSectors);
  const dhSlug = spoolActiveDh === 'ALL' ? 'Todos_DHs' : normalizeDh(spoolActiveDh).replace(/\s+/g, '_');
  const statusSlug = statusMeta ? `_${statusMeta.label.replace(/\s+/g, '_')}` : '';

  const detailRows = [['Setor', 'Código (Tipo)', 'Classificação', 'Total', 'Fixo', 'Móvel', 'Pendente', 'Recebido', 'Instalado', 'Reprovado', 'Devolvido']];
  summary.sectors.forEach(sec => {
    sec.types.forEach(t => {
      const cls = t.fixed && t.movable ? 'Fixo / Móvel' : (t.movable ? 'Móvel' : 'Fixo');
      detailRows.push([sec.name, t.code, cls, t.total, t.fixed, t.movable, t.pending, t.received, t.installed, t.rejected, t.returned]);
    });
  });

  const matrixHeader = statusMeta
    ? ['Código (Tipo)', 'Classificação', ...summary.sectors.map(s => s.name), `TOTAL (${statusMeta.label})`]
    : ['Código (Tipo)', 'Classificação', ...summary.sectors.map(s => s.name), 'TOTAL', 'Pendentes', 'Instalados'];
  const matrixRows = [matrixHeader];
  summary.allTypes.forEach(t => {
    const cls = t.fixed && t.movable ? 'Fixo / Móvel' : (t.movable ? 'Móvel' : 'Fixo');
    matrixRows.push(statusMeta
      ? [t.code, cls, ...summary.sectors.map(sec => t.bySector.get(sec.id) || 0), t.total]
      : [t.code, cls, ...summary.sectors.map(sec => t.bySector.get(sec.id) || 0), t.total, t.pending, t.installed]
    );
  });
  matrixRows.push(statusMeta
    ? ['TOTAL POR SETOR', `Fixo: ${summary.totals.fixed} / Móvel: ${summary.totals.movable}`, ...summary.sectors.map(sec => sec.total), summary.totals.total]
    : ['TOTAL POR SETOR', `Fixo: ${summary.totals.fixed} / Móvel: ${summary.totals.movable}`, ...summary.sectors.map(sec => sec.total), summary.totals.total, summary.totals.pending, summary.totals.installed]
  );

  if (typeof XLSX !== 'undefined') {
    const wb = XLSX.utils.book_new();
    const wsDetail = XLSX.utils.aoa_to_sheet(detailRows);
    const wsMatrix = XLSX.utils.aoa_to_sheet(matrixRows);
    XLSX.utils.book_append_sheet(wb, wsDetail, 'Tipos_por_Setor');
    XLSX.utils.book_append_sheet(wb, wsMatrix, 'Matriz_Setores');
    XLSX.writeFile(wb, `Suportes_Tipos_por_Setor_${dhSlug}${statusSlug}.xlsx`);
    toast(`📥 Planilha exportada: ${summary.totals.total} suportes${statusMeta ? ` (${statusMeta.label})` : ''} em ${summary.totals.sectorCount} setor(es).`);
  } else {
    const csv = detailRows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Suportes_Tipos_por_Setor_${dhSlug}${statusSlug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast('📥 CSV de tipos por setor exportado.');
  }
}

function spoolSetAuxPage(page) {
  spoolAuxPage = Math.max(1, Number(page) || 1);
  renderSpools();
}

function spoolToggleAuxShowAll() {
  spoolAuxPageSize = spoolAuxPageSize === -1 ? 80 : -1;
  spoolAuxPage = 1;
  renderSpools();
}

function spoolAuxToggleSelect(assetId, checked) {
  if (checked) spoolAuxSelectedIds.add(assetId);
  else spoolAuxSelectedIds.delete(assetId);
  renderSpools();
}

function spoolAuxTogglePageSelection(checked) {
  const tableChecks = document.querySelectorAll('.spool-aux-table tbody input[type="checkbox"]');
  tableChecks.forEach(cb => {
    const fn = cb.getAttribute('onchange') || '';
    const m = fn.match(/spoolAuxToggleSelect\('([^']+)'/);
    if (!m) return;
    if (checked) spoolAuxSelectedIds.add(m[1]);
    else spoolAuxSelectedIds.delete(m[1]);
  });
  renderSpools();
}

function spoolAuxSelectAllFiltered() {
  const source = spoolControlView === 'supports' ? spoolSupportDb : spoolIsoDb;
  const term = spoolAuxSearchTerm.trim().toLowerCase();
  source
    .filter(item => spoolActiveDh === 'ALL' || normalizeDh(item.dh) === normalizeDh(spoolActiveDh))
    .filter(item => spoolActiveSector === 'all' || item.area === spoolActiveSector)
    .filter(item => spoolActiveSubArea === 'all' || spoolTextKey(item.subArea) === spoolTextKey(spoolActiveSubArea))
    .filter(item => spoolAuxSourceFilter === 'all' || spoolSupportSourceCode(item) === spoolAuxSourceFilter)
    .filter(item => spoolAuxTypeFilter === 'all' || spoolSupportBaseCode(item.number) === spoolAuxTypeFilter)
    .filter(item => spoolAuxStatusFilter === 'all' || item.status === spoolAuxStatusFilter)
    .filter(item => !term || [item.number, item.dh, item.sectorName, item.subArea, item.diameter, item.structure, item.fixation, item.cadernoCode, item.notes, item.statusReason, item.supportType].some(v => String(v || '').toLowerCase().includes(term)))
    .forEach(item => spoolAuxSelectedIds.add(item.id));
  renderSpools();
}

function spoolAuxClearSelection() {
  spoolAuxSelectedIds.clear();
  renderSpools();
}

function spoolAuxBulkSetStatus(kind, status) {
  const ids = Array.from(spoolAuxSelectedIds);
  if (!ids.length) return;
  const source = kind === 'support' ? spoolSupportDb : spoolIsoDb;
  let reason = '';
  if (status === 'rejected' || status === 'returned') {
    const label = status === 'rejected' ? 'reprovação' : 'devolução';
    const input = prompt(`Informe o motivo da ${label} para ${ids.length} item(ns):`, '');
    if (input === null) return;
    reason = input.trim();
  }
  const now = new Date().toISOString();
  const today = getLocalDateStr();
  const userName = window.currentUser?.name || 'Operador';
  let count = 0;
  source.forEach(item => {
    if (!spoolAuxSelectedIds.has(item.id)) return;
    item.status = status;
    item.statusDate = status === 'not-started' ? '' : today;
    item.statusBy = status === 'not-started' ? '' : userName;
    item.statusReason = (status === 'rejected' || status === 'returned') ? reason : '';
    if (status === 'installed') {
      item.installedDate = today;
      item.installedAt = now;
      item.installedBy = userName;
    } else if (status === 'received') {
      item.receivedDate = today;
      item.receivedAt = now;
      item.receivedBy = userName;
    }
    item.updatedAt = now;
    count++;
  });
  spoolAuxSelectedIds.clear();
  if (count > 0) {
    spoolSaveAuxiliary();
    renderSpools();
    const meta = spoolAssetStatusMeta(status, kind);
    toast(`${meta.icon} ${count} ${kind === 'support' ? 'suporte(s)' : 'item(ns)'} marcado(s) como ${meta.label}!`);
  }
}

function spoolSetAuxSearch(value) {
  spoolAuxSearchTerm = String(value || '').trim();
  spoolAuxPage = 1;
  renderSpools();
}

function spoolSetAuxStatusFilter(status) {
  spoolAuxStatusFilter = status || 'all';
  spoolAuxPage = 1;
  renderSpools();
}

function spoolClearAuxFilters() {
  spoolAuxSearchTerm = '';
  spoolAuxStatusFilter = 'all';
  spoolAuxTypeFilter = 'all';
  spoolAuxSourceFilter = 'all';
  spoolActiveSector = 'all';
  spoolActiveSubArea = 'all';
  spoolActiveDh = 'ALL';
  spoolAuxPage = 1;
  spoolAuxSelectedIds.clear();
  localStorage.setItem('obraflow_spool_active_sector', 'all');
  localStorage.setItem('obraflow_spool_active_subarea', 'all');
  localStorage.setItem('obraflow_spool_active_dh', 'ALL');
  renderSpools();
}

function spoolOpenAssetModal(kind, assetId = '') {
  const isSupport = kind === 'support';
  const source = isSupport ? spoolSupportDb : spoolIsoDb;
  const item = source.find(entry => entry.id === assetId) || null;
  const singular = isSupport ? 'Suporte' : 'Isométrico';
  const sectorSuggestions = spoolGetAvailableSectors(spoolGetAllControlItems());
  const currentSector = item ? spoolSectorDisplayName(item) : (spoolActiveSector !== 'all' ? spoolGetSectorMeta(spoolActiveSector, spoolGetAllControlItems()).name : '');
  const currentStatus = item?.status || 'not-started';

  modal(`
    <form onsubmit="spoolSaveAsset(event, '${kind}', '${assetId}')">
      ${modalHead(`${item ? 'Editar' : 'Cadastrar'} ${singular}`, isSupport ? 'Informe o número e classifique o suporte como fixo ou móvel.' : 'Vincule o número do ISO ao setor e ao Data Hall correspondente.')}
      <div class="modal-body spool-asset-form">
        <label><span>Número do ${singular} *</span><input name="number" required value="${esc(item?.number || '')}" placeholder="Ex.: ${isSupport ? 'SUP-001' : 'ISO-DH04-001'}"></label>
        ${isSupport ? `<label><span>Tipo do suporte *</span><select name="supportType" required><option value="fixed" ${item?.supportType !== 'movable' ? 'selected' : ''}>🔒 Fixo</option><option value="movable" ${item?.supportType === 'movable' ? 'selected' : ''}>↔️ Móvel</option></select></label>` : ''}
        <label><span>Setor *</span><input name="sector" required list="spoolAssetSectorList" value="${esc(currentSector)}" placeholder="Digite ou selecione o setor"><datalist id="spoolAssetSectorList">${sectorSuggestions.map(sector => `<option value="${esc(sector.name)}"></option>`).join('')}</datalist></label>
        <label><span>Data Hall *</span><select name="dh" required>${Array.from({ length: 10 }, (_, index) => {
    const dh = `DH ${String(index + 1).padStart(2, '0')}`;
    const selectedDh = item?.dh || (spoolActiveDh !== 'ALL' ? spoolActiveDh : 'DH 04');
    return `<option value="${dh}" ${normalizeDh(selectedDh) === dh ? 'selected' : ''}>${dh}</option>`;
  }).join('')}</select></label>
        <label><span>Subárea / local específico</span><input name="subArea" value="${esc(item?.subArea || '')}" placeholder="Ex.: Chillers, corredor técnico..."></label>
        <label><span>Status</span><select name="status">${['not-started', 'received', 'installed', 'rejected', 'returned'].map(status => {
    const meta = spoolAssetStatusMeta(status, kind);
    return `<option value="${status}" ${currentStatus === status ? 'selected' : ''}>${meta.icon} ${meta.label}</option>`;
  }).join('')}</select></label>
        <label class="spool-asset-form-wide"><span>Motivo / observação do status</span><input name="statusReason" value="${esc(item?.statusReason || '')}" placeholder="Digite o motivo real quando houver reprovação ou devolução"></label>
        <label class="spool-asset-form-wide"><span>Observações gerais</span><textarea name="notes" rows="3" placeholder="Referências, pendências, localização...">${esc(item?.notes || '')}</textarea></label>
      </div>
      <div class="modal-foot"><button type="button" class="button button-outline" onclick="closeModal()">Cancelar</button><button type="submit" class="button button-green">💾 Salvar ${singular}</button></div>
    </form>
  `, 'modal-medium');
}

function spoolSaveAsset(event, kind, assetId = '') {
  event.preventDefault();
  const form = event.target;
  const source = kind === 'support' ? spoolSupportDb : spoolIsoDb;
  const number = form.elements.number.value.trim();
  const sectorName = form.elements.sector.value.trim();
  const area = normalizeSector(sectorName);
  const dh = normalizeDh(form.elements.dh.value);
  const duplicate = source.some(item => item.id !== assetId && spoolTextKey(item.number) === spoolTextKey(number) && item.area === area && normalizeDh(item.dh) === dh);
  if (duplicate) return toast(`${kind === 'support' ? 'Suporte' : 'Isométrico'} já cadastrado neste setor e Data Hall.`, true);

  const previous = source.find(item => item.id === assetId) || {};
  const status = form.elements.status.value;
  const statusReason = form.elements.statusReason.value.trim();
  if (['rejected', 'returned'].includes(status) && !statusReason) {
    return toast(`Informe o motivo / observação para o status ${spoolAssetStatusMeta(status, kind).label}.`, true);
  }
  const statusChanged = status !== previous.status;
  const now = new Date().toISOString();
  const record = {
    ...previous,
    id: previous.id || `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    kind,
    number,
    area,
    sectorName,
    dh,
    subArea: form.elements.subArea.value.trim(),
    supportType: kind === 'support' ? form.elements.supportType.value : '',
    status,
    statusReason,
    notes: form.elements.notes.value.trim(),
    statusDate: status === 'not-started' ? '' : (statusChanged ? getLocalDateStr() : (previous.statusDate || getLocalDateStr())),
    statusAt: status === 'not-started' ? '' : (statusChanged ? now : (previous.statusAt || now)),
    statusBy: status === 'not-started' ? '' : (statusChanged ? (window.currentUser?.name || 'Operador') : (previous.statusBy || window.currentUser?.name || 'Operador')),
    createdAt: previous.createdAt || now,
    updatedAt: now
  };
  if (!['rejected', 'returned'].includes(status)) record.statusReason = '';
  const index = source.findIndex(item => item.id === assetId);
  if (index >= 0) source[index] = record;
  else source.push(record);
  spoolSaveAuxiliary();
  closeModal();
  renderSpools();
  toast(`${kind === 'support' ? 'Suporte' : 'Isométrico'} ${number} salvo com sucesso!`);
}

function spoolSetAssetStatus(kind, assetId, status) {
  if (status === 'rejected' || status === 'returned') {
    spoolPromptAssetException(kind, assetId, status);
    return;
  }
  const source = kind === 'support' ? spoolSupportDb : spoolIsoDb;
  const item = source.find(entry => entry.id === assetId);
  if (!item) return;
  item.status = status;
  item.statusReason = '';
  item.statusDate = status === 'not-started' ? '' : getLocalDateStr();
  item.statusAt = status === 'not-started' ? '' : new Date().toISOString();
  item.statusBy = status === 'not-started' ? '' : (window.currentUser?.name || 'Operador');
  item.updatedAt = new Date().toISOString();
  spoolSaveAuxiliary();
  renderSpools();
  toast(`${item.number}: ${spoolAssetStatusMeta(status, kind).label}.`);
}

function spoolPromptAssetException(kind, assetId, status) {
  const source = kind === 'support' ? spoolSupportDb : spoolIsoDb;
  const item = source.find(entry => entry.id === assetId);
  if (!item) return;
  const isReturn = status === 'returned';
  const title = isReturn ? 'Registrar Devolução' : 'Registrar Reprovação';
  modal(`
    <form onsubmit="spoolConfirmAssetException(event, '${kind}', '${assetId}', '${status}')">
      ${modalHead(title, `${kind === 'support' ? 'Suporte' : 'Isométrico'} ${esc(item.number)} · ${esc(spoolSectorDisplayName(item))}`)}
      <div class="modal-body spool-exception-form">
        <label><span>${isReturn ? 'Motivo / observação da devolução' : 'Motivo da reprovação'} *</span><textarea name="reason" required rows="4" placeholder="Digite o motivo real, sem preenchimento automático">${item.status === status ? esc(item.statusReason || '') : ''}</textarea></label>
        <label><span>Data</span><input type="date" name="date" value="${item.status === status && item.statusDate ? item.statusDate : getLocalDateStr()}"></label>
        <label><span>Responsável</span><input name="responsible" value="${esc(item.status === status ? (item.statusBy || '') : (window.currentUser?.name || ''))}"></label>
      </div>
      <div class="modal-foot"><button type="button" class="button button-outline" onclick="closeModal()">Cancelar</button><button type="submit" class="button ${isReturn ? 'button-dark' : ''}" style="${isReturn ? 'background:#ea580c;color:#fff;' : 'background:#dc2626;color:#fff;'}">${isReturn ? '↩️ Confirmar Devolução' : '🔴 Confirmar Reprovação'}</button></div>
    </form>
  `, 'modal-medium');
}

function spoolConfirmAssetException(event, kind, assetId, status) {
  event.preventDefault();
  const source = kind === 'support' ? spoolSupportDb : spoolIsoDb;
  const item = source.find(entry => entry.id === assetId);
  if (!item) return;
  item.status = status;
  item.statusReason = event.target.elements.reason.value.trim();
  item.statusDate = event.target.elements.date.value || getLocalDateStr();
  item.statusAt = buildIsoFromLocalDateAndTime(item.statusDate, getLocalTimeStr());
  item.statusBy = event.target.elements.responsible.value.trim() || (window.currentUser?.name || 'Operador');
  item.updatedAt = new Date().toISOString();
  spoolSaveAuxiliary();
  closeModal();
  renderSpools();
  toast(`${item.number} marcado como ${spoolAssetStatusMeta(status, kind).label}.`);
}

function spoolDeleteAsset(kind, assetId) {
  const source = kind === 'support' ? spoolSupportDb : spoolIsoDb;
  const item = source.find(entry => entry.id === assetId);
  if (!item || !confirm(`Excluir ${kind === 'support' ? 'o suporte' : 'o isométrico'} ${item.number}?`)) return;
  if (kind === 'support') spoolSupportDb = spoolSupportDb.filter(entry => entry.id !== assetId);
  else spoolIsoDb = spoolIsoDb.filter(entry => entry.id !== assetId);
  spoolSaveAuxiliary();
  renderSpools();
  toast(`${item.number} excluído.`);
}

function spoolCancelProtectedDelete() {
  spoolPendingProtectedDelete = null;
  closeModal();
}

function spoolRequestProtectedDelete({ title, description, count, itemLabel, action }) {
  if (!count || typeof action !== 'function') return;
  spoolPendingProtectedDelete = { action, count, itemLabel };
  modal(`
    <form onsubmit="spoolConfirmProtectedDelete(event)">
      ${modalHead(title, 'Esta ação exige confirmação com a senha do usuário conectado.')}
      <div class="modal-body" style="display:grid;gap:14px;">
        <div style="padding:13px 14px;border:1.5px solid #ef4444;border-radius:10px;background:#fef2f2;color:#991b1b;">
          <strong style="display:block;margin-bottom:4px;">⚠️ Exclusão protegida de ${count} ${esc(itemLabel)}</strong>
          <span style="font-size:12px;line-height:1.5;">${esc(description)}</span>
        </div>
        <label class="spool-delete-password-box">
          <span style="font-size:12px;font-weight:800;color:#0f172a;">Senha ou PIN de acesso *</span>
          <input id="spoolDeletePasswordInput" type="password" name="password" required autocomplete="current-password" placeholder="Digite sua senha para confirmar">
          <small style="color:#64748b;">Use a mesma senha ou PIN usado para entrar no ObraFlow.</small>
        </label>
      </div>
      <div class="modal-foot">
        <button type="button" class="button button-outline" onclick="spoolCancelProtectedDelete()">Cancelar</button>
        <button id="spoolProtectedDeleteSubmit" type="submit" class="button" style="background:#dc2626;color:#fff;font-weight:800;">🔒 Confirmar exclusão</button>
      </div>
    </form>
  `, 'modal-medium');
  setTimeout(() => document.getElementById('spoolDeletePasswordInput')?.focus(), 50);
}

async function spoolValidateProtectedDeletePassword(password) {
  const informedPassword = String(password || '').trim();
  if (!informedPassword) return false;

  const activeUser = typeof currentUser !== 'undefined' ? currentUser : null;
  const approvals = typeof userApprovals !== 'undefined' && Array.isArray(userApprovals) ? userApprovals : [];
  const activeEmail = String(activeUser?.email || '').trim().toLowerCase();
  const approval = approvals.find(user =>
    (activeUser?.id && user?.id === activeUser.id) ||
    (activeEmail && String(user?.email || '').trim().toLowerCase() === activeEmail)
  );
  if (approval?.password) return String(approval.password) === informedPassword;

  const client = typeof getSupabase === 'function' ? getSupabase() : null;
  if (activeEmail && client?.auth?.signInWithPassword) {
    try {
      const { error } = await client.auth.signInWithPassword({ email: activeEmail, password: informedPassword });
      if (!error) return true;
    } catch (error) {
      console.warn('Não foi possível validar a senha para exclusão protegida:', error);
    }
  }

  // Fallback apenas se o usuário não tiver senha cadastrada no perfil/Supabase
  if (!approval?.password && !activeEmail && (informedPassword === '1234' || informedPassword === '0000')) {
    return true;
  }
  return false;
}

async function spoolConfirmProtectedDelete(event) {
  event.preventDefault();
  const pending = spoolPendingProtectedDelete;
  if (!pending) return closeModal();

  const submitButton = document.getElementById('spoolProtectedDeleteSubmit');
  const password = event.target.elements.password?.value || '';
  if (submitButton) {
    submitButton.disabled = true;
    submitButton.textContent = '⏳ Validando senha...';
  }

  const validPassword = await spoolValidateProtectedDeletePassword(password);
  if (!validPassword) {
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = '🔒 Confirmar exclusão';
    }
    event.target.elements.password?.select();
    return toast('Senha incorreta. Nenhum item foi excluído.', true);
  }

  spoolPendingProtectedDelete = null;
  closeModal();
  try {
    await pending.action();
  } catch (error) {
    console.error('Falha na exclusão protegida:', error);
    toast('Não foi possível concluir a exclusão. Os dados foram preservados.', true);
  }
}

function spoolClearSupportsInCurrentLocation() {
  const items = spoolSupportDb.filter(item =>
    (spoolActiveDh === 'ALL' || normalizeDh(item.dh) === normalizeDh(spoolActiveDh)) &&
    (spoolActiveSector === 'all' || item.area === spoolActiveSector) &&
    (spoolActiveSubArea === 'all' || spoolTextKey(item.subArea) === spoolTextKey(spoolActiveSubArea)) &&
    (spoolAuxSourceFilter === 'all' || spoolSupportSourceCode(item) === spoolAuxSourceFilter) &&
    (spoolAuxTypeFilter === 'all' || spoolSupportBaseCode(item.number) === spoolAuxTypeFilter)
  );
  if (!items.length) return toast('Não há suportes neste recorte para excluir.', true);

  const ids = new Set(items.map(item => item.id));
  const sectorLabel = spoolActiveSector === 'all' ? 'todos os setores' : spoolGetSectorMeta(spoolActiveSector, spoolSupportDb).name;
  const subAreaLabel = spoolActiveSubArea === 'all' ? '' : `, ambiente ${spoolActiveSubArea}`;
  const typeLabel = spoolAuxTypeFilter === 'all' ? '' : `, código ${spoolAuxTypeFilter}`;
  const srcLabel = spoolAuxSourceFilter === 'all' ? '' : `, caderno ${spoolAuxSourceFilter}`;
  const dhLabel = spoolActiveDh === 'ALL' ? 'todos os Data Halls' : spoolActiveDh;
  spoolRequestProtectedDelete({
    title: 'Excluir todos os suportes deste filtro?',
    description: `Serão excluídos ${items.length} suporte(s) de ${sectorLabel}${subAreaLabel}${typeLabel}${srcLabel}, ${dhLabel}. Esta ação exige sua senha e será sincronizada com os outros aparelhos.`,
    count: items.length,
    itemLabel: items.length === 1 ? 'suporte' : 'suportes',
    action: () => {
      spoolSupportDb = spoolSupportDb.filter(item => !ids.has(item.id));
      spoolAuxSelectedIds.clear();
      spoolSaveAuxiliary();
      renderSpools();
      toast(`🗑️ ${items.length} suporte(s) excluído(s) com senha confirmada.`);
    }
  });
}

function spoolRenderTagSearchFeedback(filteredSpools = []) {
  if (!spoolIsTagListSearch()) {
    return '<span style="color:#64748b;">Digite uma ou mais tags; separe várias por vírgulas.</span>';
  }

  const summary = spoolGetTagSearchSummary(filteredSpools);
  const missingPreview = summary.missingTerms.slice(0, 8).map(esc).join(', ');
  const remainingMissing = Math.max(0, summary.missingTerms.length - 8);

  return `
    <span style="color:${summary.matchedSpools ? '#166534' : '#b91c1c'}; font-weight:800;">
      ${summary.foundTerms.length} de ${summary.terms.length} tag(s) encontrada(s) no filtro atual · ${summary.matchedSpools} spool(s)
    </span>
    ${summary.missingTerms.length ? `
      <span title="Tags não encontradas: ${esc(summary.missingTerms.join(', '))}" style="color:#b91c1c; font-weight:700;">
        Não encontradas no filtro atual: ${missingPreview}${remainingMissing ? ` e mais ${remainingMissing}` : ''}
      </span>
    ` : ''}
    ${summary.matchedSpools ? `
      <button type="button" class="button compact" onclick="spoolSelectTagSearchResults()" style="height:28px; padding:2px 9px; background:#2563eb; color:#ffffff; border:none; font-size:11px; font-weight:800; white-space:nowrap;">
        ✓ Selecionar os ${summary.matchedSpools} encontrados
      </button>
    ` : ''}
  `;
}

/* ==========================================================================
   RENDERIZAÇÃO DA TELA PRINCIPAL (renderSpools)
   ========================================================================== */
function renderSpools() {
  const app = document.getElementById('app');
  if (!app) return;

  if (spoolControlView === 'planta3d') {
    const navCount = document.getElementById('navSpoolCount');
    if (navCount) navCount.textContent = spoolDb.length + spoolSupportDb.length;
    if (window.ProjetosVistas && window.ProjetosVistas.isMounted()) {
      const topSpoolBtn = document.getElementById('pvTopSpoolBtn');
      const topSupBtn = document.getElementById('pvTopSupBtn');
      if (topSpoolBtn) topSpoolBtn.textContent = `← Lista de Spools (${spoolDb.length})`;
      if (topSupBtn) topSupBtn.textContent = `🧰 Suportes (${spoolSupportDb.length})`;
      window.ProjetosVistas.refreshSpools();
      return;
    }
    app.innerHTML = `
      <div class="p3d-page-strip">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <button id="pvTopSpoolBtn" type="button" class="button button-outline compact" onclick="spoolSelectControlView('spools')">← Lista de Spools (${spoolDb.length})</button>
          <button id="pvTopSupBtn" type="button" class="button button-outline compact" onclick="spoolSelectControlView('supports')">🧰 Suportes (${spoolSupportDb.length})</button>
          <strong style="font-size:15px;color:#0f172a;">📐 Projetos Hidráulicos · Vista 2D Fiel ao Projeto & Cadernos</strong>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <button type="button" class="button compact" onclick="spoolOpenQuickReceiveModal()" style="background:#f59e0b;color:#ffffff;font-weight:800;border:none;" title="Conferência matinal rápida: receba spools por TAG e quantidade sem sair desta tela">📥 Recebimento Rápido</button>
          <span id="spoolSyncBadge" class="spool-sync-badge">${icon('clock')} Online (${spoolDb.length} spools)</span>
          <button id="spoolForceSyncButton" class="button button-outline compact" onclick="spoolForceSyncNow()" title="Sincronizar spools com Supabase">🔄 Atualizar</button>
        </div>
      </div>
      <div id="planta3dHost"></div>
    `;
    if (window.ProjetosVistas) {
      window.ProjetosVistas.mount(document.getElementById('planta3dHost'));
    } else if (window.Planta3D) {
      window.Planta3D.mount(document.getElementById('planta3dHost'));
    }
    if (!spoolAutoSpoolsSynced) {
      spoolEnsureProjectSpoolsLoaded();
    }
    return;
  }

  if (spoolControlView === 'supports') {
    spoolRenderAuxiliaryControl(app, 'support');
    return;
  }

  spoolNormalizeSpoolsInPlace();
  const todayStr = getLocalDateStr();
  const filterDate = spoolSelectedDate || todayStr;
  // Usa exclusivamente os spools reais (filtrados pelos DHs ativos) para que o dropdown
  // de Setor da Obra nunca misture setores exclusivos de Suportes ou rótulos vazios.
  const spoolsForSectorOptions = spoolDb.filter(s => {
    const matchDh = spoolActiveDh === 'ALL' || normalizeDh(s.dh) === normalizeDh(spoolActiveDh);
    const matchMultiDh = !spoolMultiFilters.dh.length || spoolMultiFilters.dh.some(dh => normalizeDh(s.dh) === normalizeDh(dh));
    return matchDh && matchMultiDh;
  });
  const availableSectors = spoolGetAvailableSectors(spoolsForSectorOptions);
  const availableSectorIds = new Set(availableSectors.map(sector => sector.id));

  // Remove setores selecionados que não existem mais na base atual de spools
  if (spoolMultiFilters.sector.length) {
    spoolMultiFilters.sector = spoolMultiFilters.sector.filter(id => availableSectorIds.has(id));
  }

  // Um setor salvo de uma planilha antiga não pode manter a tela vazia depois
  // que outra planilha, com setores diferentes, substituir a base.
  if (spoolActiveSector !== 'all' && !availableSectorIds.has(spoolActiveSector)) {
    spoolActiveSector = 'all';
    spoolActiveSubArea = 'all';
    localStorage.setItem('obraflow_spool_active_sector', 'all');
    localStorage.setItem('obraflow_spool_active_subarea', 'all');
  }

  const availableSubAreas = spoolGetAvailableSubAreas(spoolsForSectorOptions, spoolActiveSector);
  const allAvailableSubAreas = spoolGetAvailableSubAreas(spoolsForSectorOptions, 'all');
  const availableSubAreaIds = new Set(allAvailableSubAreas.map(sub => sub.id));
  if (spoolMultiFilters.subarea.length) {
    spoolMultiFilters.subarea = spoolMultiFilters.subarea.filter(sub => availableSubAreaIds.has(spoolCanonicalSubArea(sub, 'all')));
  }
  const activeSubAreaKey = spoolCanonicalSubArea(spoolActiveSubArea, spoolActiveSector);
  if (spoolActiveSubArea !== 'all' && !availableSubAreas.some(sub => sub.id === activeSubAreaKey)) {
    spoolActiveSubArea = 'all';
    spoolMultiFilters.subarea = [];
    localStorage.setItem('obraflow_spool_active_subarea', 'all');
  }

  // Atualizar badge do menu lateral com o total de spools cadastrados
  const navCount = document.getElementById('navSpoolCount');
  if (navCount) navCount.textContent = spoolDb.length + spoolSupportDb.length;

  // Lista com todos os filtros aplicados
  const filteredSpools = spoolFilterList(spoolDb);
  const filteredLength = spoolSumLength(filteredSpools);
  const filteredLengthCount = spoolKnownLengthCount(filteredSpools);
  const defaultPageSize = window.innerWidth <= 768 ? SPOOL_MOBILE_PAGE_SIZE : SPOOL_DESKTOP_PAGE_SIZE;
  const pageSize = spoolCustomPageSize === -1 ? Math.max(1, filteredSpools.length) : (spoolCustomPageSize > 0 ? spoolCustomPageSize : defaultPageSize);
  const totalRenderPages = Math.max(1, Math.ceil(filteredSpools.length / pageSize));
  spoolRenderPage = Math.min(Math.max(1, spoolRenderPage), totalRenderPages);
  const renderStart = (spoolRenderPage - 1) * pageSize;
  const renderedSpools = filteredSpools.slice(renderStart, renderStart + pageSize);
  const renderPageMeta = {
    page: spoolRenderPage,
    totalPages: totalRenderPages,
    total: filteredSpools.length,
    start: filteredSpools.length ? renderStart + 1 : 0,
    end: Math.min(renderStart + pageSize, filteredSpools.length)
  };
  if (spoolMultiSelectMode && spoolSelectedIds.size) {
    const visibleIds = new Set(filteredSpools.map(item => item.id));
    spoolSelectedIds = new Set(Array.from(spoolSelectedIds).filter(id => visibleIds.has(id)));
  }

  // Spools para cálculo dos KPIs superiores
  const baseSectorSpools = spoolDb.filter(s => {
    const matchSec = spoolActiveSector === 'all' || s.area === spoolActiveSector;
    const matchMultiSector = !spoolMultiFilters.sector.length || spoolMultiFilters.sector.includes(s.area);
    const matchSub = spoolActiveSubArea === 'all' ||
      spoolCanonicalSubArea(s.subArea, s.area) === spoolCanonicalSubArea(spoolActiveSubArea, spoolActiveSector);
    const matchMultiSub = !spoolMultiFilters.subarea.length || spoolMultiFilters.subarea.some(subarea =>
      spoolCanonicalSubArea(s.subArea, s.area) === spoolCanonicalSubArea(subarea, s.area)
    );
    const matchDh = spoolActiveDh === 'ALL' || normalizeDh(s.dh) === normalizeDh(spoolActiveDh);
    const matchMultiDh = !spoolMultiFilters.dh.length || spoolMultiFilters.dh.some(dh => normalizeDh(s.dh) === normalizeDh(dh));
    return matchSec && matchMultiSector && matchSub && matchMultiSub && matchDh && matchMultiDh;
  });

  // Métricas do Setor / DH Ativo
  const straightSpools = baseSectorSpools.filter(s => s.type === 'straight');
  const valveSpools = baseSectorSpools.filter(s => s.type === 'valve');
  const branchSpools = baseSectorSpools.filter(s => s.type === 'branch');

  const straightDone = straightSpools.filter(s => s.status === 'installed').length;
  const valveDone = valveSpools.filter(s => s.status === 'installed').length;
  const branchDone = branchSpools.filter(s => s.status === 'installed').length;

  const installedToday = baseSectorSpools.filter(s => s.status === 'installed' && (s.installedDate === filterDate || (s.installedAt && formatSpoolLocalDate(s.installedAt) === filterDate)));
  const receivedToday = baseSectorSpools.filter(s => (s.status === 'received' || s.status === 'installed') && (s.receivedDate === filterDate || (s.receivedAt && formatSpoolLocalDate(s.receivedAt) === filterDate)));
  const rejectedCount = baseSectorSpools.filter(s => s.status === 'rejected').length;
  const rejectedToday = baseSectorSpools.filter(s => s.status === 'rejected' && (s.rejectedDate === filterDate || (s.rejectedAt && formatSpoolLocalDate(s.rejectedAt) === filterDate)));
  const returnedCount = baseSectorSpools.filter(s => s.status === 'returned').length;
  const returnedToday = baseSectorSpools.filter(s => s.status === 'returned' && (s.returnedDate === filterDate || (s.returnedAt && formatSpoolLocalDate(s.returnedAt) === filterDate)));
  const totalPending = baseSectorSpools.filter(s => s.status === 'not-started').length;
  const totalInstalled = baseSectorSpools.filter(s => s.status === 'installed').length;
  const totalLength = spoolSumLength(baseSectorSpools);
  const installedLength = spoolSumLength(baseSectorSpools.filter(s => s.status === 'installed'));
  const pendingLength = spoolSumLength(baseSectorSpools.filter(s => s.status === 'not-started'));
  const remainingLength = spoolSumLength(baseSectorSpools.filter(s => s.status !== 'installed'));
  const installedTodayLength = spoolSumLength(installedToday);
  const receivedTodayLength = spoolSumLength(receivedToday);
  const knownLengthCount = spoolKnownLengthCount(baseSectorSpools);

  const sectorMeta = spoolGetSectorMeta(spoolActiveSector, spoolDb);

  // Lista dinâmica de diâmetros presentes no banco
  const availableDiameters = [...new Set(spoolDb.map(s => s.diameter).filter(Boolean))].sort();

  app.innerHTML = `
    ${pageHeader(
    'Controle Operacional de Spools e Suportes',
    'Um único controle para os mesmos setores, subáreas e Data Halls. Use o filtro de tipo para alternar a lista.',
    'MÓDULO DE REFRIGERAÇÃO & TUBULAÇÃO',
    `<span id="spoolSyncBadge" class="spool-sync-badge">${icon('clock')} Online (${spoolDb.length} spools)</span>
       <button type="button" class="button" onclick="spoolOpenQuickReceiveModal()" style="background:#f59e0b; color:#ffffff; font-weight:800; border:none;" title="Conferência matinal rápida: receba spools por TAG, quantidade e local de descarga">📥 Recebimento Rápido</button>
       <button id="spoolForceSyncButton" class="button button-outline" onclick="spoolForceSyncNow()" title="Buscar agora as alterações feitas no tablet ou em outro computador">🔄 Atualizar agora</button>
       <button class="button ${spoolSafeTapMode ? 'button-green' : 'button-outline'}" onclick="spoolToggleSafeTapMode()" title="${spoolSafeTapMode ? 'Modo Seguro ATIVO: toque abre menu de ações deliberadas' : 'Modo Rápido: toque alterna status diretamente'}" style="font-size:12px;">${spoolSafeTapMode ? '🛡️ Modo Seguro' : '⚡ Modo Rápido'}</button>
       <button class="button ${spoolMultiSelectMode ? 'button-green' : 'button-outline'}" onclick="spoolToggleMultiSelectMode()" title="Selecionar vários spools e alterar status em lote" style="font-size:12px;">${spoolMultiSelectMode ? '☑️ Seleção Ativa' : '☑️ Selecionar Vários'}</button>
       ${spoolMultiSelectMode ? `<button class="button button-outline" onclick="spoolSelectAllVisible()" title="Selecionar os spools exibidos pelos filtros atuais" style="font-size:12px;">✓ Marcar Visíveis (${filteredSpools.length})</button>
       <button class="button button-outline" onclick="spoolClearSelection()" title="Limpar a seleção atual" style="font-size:12px;">✕ Desmarcar</button>` : ''}
       <button class="button button-green" onclick="spoolOpenExportModal()" title="Exportar planilha Excel (.xlsx)">${icon('download')} Baixar Planilha</button>
       <button class="button button-dark" onclick="spoolOpenReportPDF('daily')" title="Gerar relatório em PDF com logos Heating & Afonso França">${icon('print')} Relatório PDF</button>
       <button class="button button-outline" onclick="spoolOpenImportModal()" title="Subir planilha Excel (.xlsx) ou CSV">${icon('upload')} Subir Planilha</button>
       <button class="button button-green" onclick="spoolCopyFilteredReport()" title="Copiar spools com filtros atuais para WhatsApp">${icon('clipboard')} Copiar Filtrados (${filteredSpools.length})</button>
       <button class="button button-outline" onclick="spoolCopyDailyReport('${filterDate}')" title="Copiar fechamento do dia para o WhatsApp">${icon('calendar')} Fechamento do Dia</button>
       <button class="button button-outline" onclick="spoolOpenCopyModal()" title="Mais opções de cópia e compartilhamento">${icon('share')} Opções Copiar</button>
       <button class="button button-outline" onclick="spoolOpenManualEntryModal()" title="Escrever / colar tags manualmente">${icon('plus')} Escrever Spools</button>`
  )}

    ${spoolRenderKindFilter()}

    <!-- BANNER DE AJUDA SE O FILTRO ATUAL ESTIVER VAZIO MAS EXISTIREM SPOOLS CADASTRADOS -->
    ${(filteredSpools.length === 0 && spoolDb.length > 0) ? `
      <div style="background:#eff6ff; border:1.5px solid #3b82f6; border-radius:12px; padding:16px 20px; margin-bottom:18px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; box-shadow:0 2px 10px rgba(59,130,246,0.12);">
        <div style="display:flex; align-items:center; gap:12px;">
          <span style="font-size:28px;">🔍</span>
          <div>
            <strong style="color:#1d4ed8; font-size:15px; font-weight:800; display:block;">
              Você possui ${spoolDb.length} spools cadastrados no sistema!
            </strong>
            <span style="color:#2563eb; font-size:13px; font-weight:600;">
              O filtro atual (${sectorMeta.name} · ${spoolActiveDh}) não possui spools. Clique ao lado para visualizar os seus spools imediatamente:
            </span>
          </div>
        </div>
        <div style="display:flex; gap:8px;">
          <button type="button" class="button button-green" onclick="spoolShowAllMySpools()" style="font-weight:800; padding:10px 18px; font-size:13px;">
            👁️ Mostrar Meus ${spoolDb.length} Spools Agora
          </button>
        </div>
      </div>
    ` : ''}

    <!-- 1. PAINEL DE FECHAMENTO DO DIA & METAS -->
    <section class="spool-daily-close">
      <div class="spool-kpi-card tone-installed ${spoolListFilter === 'installed_today' ? 'is-active-tab' : ''}" onclick="spoolSetFilter('installed_today')" title="Clique para ver os tubos instalados no dia">
        <span class="spool-kpi-label">INSTALADOS NO DIA <span class="spool-kpi-badge badge-good">VER LISTA 🟢</span></span>
        <div class="spool-kpi-val">+${installedToday.length} <small style="font-size:15px; color:#047857;">· ${formatSpoolMeters(installedTodayLength, '0 m')}</small></div>
        <div class="spool-kpi-sub">${filterDate === todayStr ? 'Montados Hoje' : `Montados em ${new Date(filterDate + 'T12:00:00').toLocaleDateString('pt-BR')}`} · Clique p/ listar</div>
      </div>

      <div class="spool-kpi-card tone-received ${spoolListFilter === 'received_today' ? 'is-active-tab' : ''}" onclick="spoolSetFilter('received_today')" title="Clique para ver os tubos recebidos no dia">
        <span class="spool-kpi-label">RECEBIDOS NO DIA <span class="spool-kpi-badge badge-good">VER LISTA 🟡</span></span>
        <div class="spool-kpi-val">+${receivedToday.length} <small style="font-size:15px; color:#b45309;">· ${formatSpoolMeters(receivedTodayLength, '0 m')}</small></div>
        <div class="spool-kpi-sub">Descarregados e conferidos · Clique p/ listar</div>
      </div>

      <div class="spool-kpi-card tone-straight ${spoolListFilter === 'straight' ? 'is-active-tab' : ''}" onclick="spoolSetFilter('straight')" title="Clique para filtrar trechos retos">
        <span class="spool-kpi-label">📏 TRECHOS RETOS (LINHA RETA)</span>
        <div class="spool-kpi-val">${straightDone} <small style="font-size:15px; color:#94a3b8;">/ ${straightSpools.length}</small></div>
        <div class="spool-kpi-sub">${straightSpools.length ? Math.round((straightDone / straightSpools.length) * 100) : 0}% montado · Restam ${straightSpools.length - straightDone} tubos</div>
      </div>

      <div class="spool-kpi-card ${spoolListFilter === 'branch' ? 'is-active-tab' : ''}" onclick="spoolSetFilter('branch')" title="Clique para filtrar derivações">
        <span class="spool-kpi-label">📐 DERIVAÇÕES (RAMAIS)</span>
        <div class="spool-kpi-val">${branchDone} <small style="font-size:15px; color:#94a3b8;">/ ${branchSpools.length}</small></div>
        <div class="spool-kpi-sub">${branchSpools.length ? Math.round((branchDone / branchSpools.length) * 100) : 0}% montado · Restam ${branchSpools.length - branchDone} ramais</div>
      </div>

      <div class="spool-kpi-card ${spoolListFilter === 'pending' ? 'is-active-tab' : ''}" onclick="spoolSetFilter('pending')" title="Clique para ver os tubos pendentes">
        <span class="spool-kpi-label">RESTANTE NO RECORTE</span>
        <div class="spool-kpi-val">${totalPending} <small style="font-size:14px; font-weight:700; color:#94a3b8;">· ${formatSpoolMeters(pendingLength, '0 m')} pendentes</small></div>
        <div class="spool-kpi-sub">${formatSpoolMeters(remainingLength, '0 m')} a instalar · ${formatSpoolMeters(installedLength, '0 m')} instalados · Total: ${formatSpoolMeters(totalLength, '0 m')} (${knownLengthCount}/${baseSectorSpools.length} medidos)</div>
      </div>

      <div class="spool-kpi-card tone-rejected ${spoolListFilter === 'rejected' ? 'is-active-tab' : ''}" onclick="spoolSetFilter('rejected')" title="Clique para ver os tubos reprovados / em quarentena" style="border-left: 4px solid #ef4444; background: ${spoolListFilter === 'rejected' ? '#fee2e2' : '#fff5f5'};">
        <span class="spool-kpi-label" style="color:#b91c1c;">🔴 REPROVADOS / QUARENTENA <span class="spool-kpi-badge" style="background:#fee2e2; color:#b91c1c; border:1px solid #fca5a5;">VER LISTA</span></span>
        <div class="spool-kpi-val" style="color:#dc2626;">${rejectedCount} ${rejectedToday.length ? `<small style="font-size:14px; font-weight:800; color:#b91c1c;">(+${rejectedToday.length} hoje)</small>` : ''}</div>
        <div class="spool-kpi-sub" style="color:#991b1b;">Tubulações bloqueadas / retrabalho · Clique p/ listar</div>
      </div>

      <div class="spool-kpi-card ${spoolListFilter === 'returned' ? 'is-active-tab' : ''}" onclick="spoolSetFilter('returned')" title="Clique para ver os tubos devolvidos" style="border-left:4px solid #f97316; background:${spoolListFilter === 'returned' ? '#ffedd5' : '#fff7ed'};">
        <span class="spool-kpi-label" style="color:#9a3412;">↩️ DEVOLVIDOS <span class="spool-kpi-badge" style="background:#ffedd5;color:#9a3412;border:1px solid #fdba74;">VER LISTA</span></span>
        <div class="spool-kpi-val" style="color:#ea580c;">${returnedCount} ${returnedToday.length ? `<small style="font-size:14px;font-weight:800;color:#9a3412;">(+${returnedToday.length} hoje)</small>` : ''}</div>
        <div class="spool-kpi-sub" style="color:#9a3412;">Tubos que saíram da obra para devolução</div>
      </div>
    </section>

    <!-- 2. FILTROS PRINCIPAIS: substituem os antigos botões rápidos redundantes -->
    <div class="spool-filters-bar" aria-label="Filtros de Spools">
      ${spoolRenderMultiFilter('spoolFilterDhSelect', 'dh', 'Data Hall (DH):', 'Todos os DHs', Array.from({ length: 10 }, (_, i) => { const dh = `DH ${String(i + 1).padStart(2, '0')}`; return { value: dh, label: dh }; }))}
      ${spoolRenderMultiFilter('spoolFilterSectorSelect', 'sector', 'Setor da Obra:', 'Todos os Setores', availableSectors.map(sec => ({ value: sec.id, label: `${sec.icon} ${esc(sec.name)}` })))}
      ${allAvailableSubAreas.length ? spoolRenderMultiFilter('spoolFilterSubAreaSelect', 'subarea', 'Sub\u00e1rea:', 'Todas as Sub\u00e1reas', allAvailableSubAreas.map(sub => ({ value: sub.id, label: esc(sub.name) }))) : ''}
      <!-- Situacao atual da peca; datas sao filtradas somente no bloco abaixo -->
      <div class="spool-filter-group">
        <label class="spool-filter-label" for="spoolFilterStatusSelect">Situa\u00e7\u00e3o atual:</label>
        <details id="spoolFilterStatusSelect" class="spool-status-multiselect">
          <summary><span id="spoolStatusFilterSummary">${spoolHasStatusFilter() ? `${spoolStatusFilter.length} status selecionado(s)` : 'Todos os Status'}</span></summary>
          <div class="spool-status-options">
            <label><input type="checkbox" value="all" ${!spoolHasStatusFilter() ? 'checked' : ''} onchange="spoolToggleStatusFilter(this.value, this.checked)"> Todos os Status</label>
            ${SPOOL_STATUS_OPTIONS.map(status => `<label><input type="checkbox" value="${status.value}" ${spoolStatusFilter.includes(status.value) ? 'checked' : ''} onchange="spoolToggleStatusFilter(this.value, this.checked)"> ${status.label}</label>`).join('')}
          </div>
        </details>
      </div>

      ${spoolRenderMultiFilter('spoolFilterTypeSelect', 'type', 'Classifica\u00e7\u00e3o:', 'Todas as Pe\u00e7as', [
    { value: 'straight', label: '\ud83d\udccf Trecho Reto' },
    { value: 'branch', label: '\ud83d\udcd0 Deriva\u00e7\u00e3o (Ramal)' },
    { value: 'valve', label: 'V\u00e1lvula' }
  ])}
      ${spoolRenderMultiFilter('spoolFilterDiaSelect', 'diameter', 'Di\u00e2metro:', 'Todos os Di\u00e2metros', availableDiameters.map(d => ({ value: d, label: esc(d) })))}
      <!-- Filtro por Dia de Movimentação -->
      <div class="spool-filter-group" style="min-width:260px;">
        <label class="spool-filter-label" for="spoolMainDateFilter" style="display:flex; justify-content:space-between; align-items:center;">
          <span>📅 Movimentação por dia:</span>
          ${spoolDateFilterMode !== 'all' ? `
            <span style="font-size:10px; background:#dcfce7; color:#15803d; padding:1px 6px; border-radius:4px; font-weight:800;">
              ATIVO: ${formatSpoolDateDisplay(filterDate)}
            </span>
          ` : `
            <span style="font-size:10px; color:#64748b; font-weight:600;">(Todas as datas)</span>
          `}
        </label>
        <div style="display:flex; align-items:center; gap:4px; flex-wrap:wrap;">
          <input type="date" id="spoolMainDateFilter" class="spool-filter-input" value="${spoolDateFilterMode !== 'all' ? filterDate : ''}" onchange="spoolSetSelectedDate(this.value, true)" style="height:36px; padding:0 8px; font-weight:700; background:#ffffff; border:1.5px solid ${spoolDateFilterMode !== 'all' ? '#16a34a' : '#cbd5e1'}; border-radius:6px; cursor:pointer; width:130px; font-size:12px;" title="Clique para escolher a data">
          <button type="button" class="button compact ${spoolDateFilterMode !== 'all' && filterDate === todayStr ? 'button-green' : 'button-outline'}" onclick="spoolQuickFilterDay('${todayStr}')" style="height:36px; padding:0 8px; font-size:11px; font-weight:800;" title="Ver movimentações de hoje">
            Hoje
          </button>
          <button type="button" class="button compact ${spoolDateFilterMode !== 'all' && filterDate === new Date(Date.now() - 86400000).toISOString().slice(0, 10) ? 'button-green' : 'button-outline'}" onclick="spoolQuickFilterDay('${new Date(Date.now() - 86400000).toISOString().slice(0, 10)}')" style="height:36px; padding:0 8px; font-size:11px; font-weight:800;" title="Ver movimentações de ontem">
            Ontem
          </button>
          ${spoolDateFilterMode !== 'all' ? `
            <button type="button" class="button compact" onclick="spoolClearDateFilter()" style="height:36px; padding:0 6px; font-size:11px; font-weight:800; background:#fee2e2; color:#b91c1c; border:1px solid #fca5a5;" title="Limpar filtro de data e ver todas">✕ Todas</button>
          ` : ''}
        </div>
      </div>

      <!-- Campo de Busca Textual -->
      <div class="spool-filter-group" style="flex:1; min-width:280px;">
        <label class="spool-filter-label" for="spoolSearchInput">🔍 Buscar por TAG / DH:</label>
        <input type="search" id="spoolSearchInput" class="spool-filter-input" placeholder="Ex.: 1104, 1108, 1109 (separe por vírgulas)" value="${esc(spoolSearchTerm)}" oninput="spoolHandleSearchInput(this)" autocomplete="off" style="width:100%;">
        <div id="spoolTagSearchFeedback" aria-live="polite" style="display:flex; align-items:center; gap:7px; flex-wrap:wrap; min-height:18px; margin-top:4px; font-size:10px; line-height:1.3;">
          ${spoolRenderTagSearchFeedback(filteredSpools)}
        </div>
      </div>

      <!-- Botão Limpar Filtros -->
      ${(spoolHasStatusFilter() || spoolHasMultiFilters() || spoolDateFilterMode !== 'all' || spoolTypeFilter !== 'all' || spoolDiameterFilter !== 'all' || spoolListFilter !== 'all' || spoolSearchTerm || spoolActiveSector !== 'all' || spoolActiveDh !== 'ALL' || spoolActiveSubArea !== 'all') ? `
        <div class="spool-filter-group">
          <button type="button" class="button button-outline compact" onclick="spoolClearAllFilters()" style="color:#ef4444; border-color:#fca5a5; font-weight:800; height:36px;">
            ✕ Limpar Filtros
          </button>
        </div>
      ` : ''}

      ${(spoolActiveDh !== 'ALL' && spoolDb.some(s => normalizeDh(s.dh) === normalizeDh(spoolActiveDh))) ? `
        <div class="spool-filter-group">
          <button type="button" class="button compact spool-protected-delete-button" onclick="spoolClearDh('${spoolActiveDh}')" title="Exige a senha do usuário conectado">
            ${icon('trash')} Excluir ${spoolActiveDh} 🔒
          </button>
        </div>
      ` : ''}

      <!-- Botões de Ação Direta no Toolbar: Copiar Filtro, PDF com Logos e Excel -->
      <div class="spool-filter-group" style="margin-left:auto; display:flex; gap:8px; flex-wrap:wrap;">
        <button type="button" class="button button-outline compact" onclick="spoolCopyFilteredReport()" style="height:36px; font-weight:800; color:#0f172a; border-color:#cbd5e1; background:#ffffff;" title="Copiar os ${filteredSpools.length} spools filtrados na tela para WhatsApp">
          ${icon('clipboard')} Copiar Filtro (${filteredSpools.length})
        </button>
        <button type="button" class="button button-outline compact" onclick="spoolOpenReportPDF('daily')" style="height:36px; font-weight:800; color:#0f172a; border-color:#cbd5e1; background:#ffffff;" title="Gerar relatório executivo em PDF com as logos da Heating Cooling e Afonso França">
          ${icon('print')} Relatório PDF
        </button>
        <button type="button" class="button button-green compact" onclick="spoolOpenExportModal()" style="height:36px; font-weight:800;" title="Opções de download da planilha em Excel">
          ${icon('download')} Baixar Planilha
        </button>
      </div>
    </div>

    ${spoolRenderSectorMap(spoolDb, availableSectors)}

    <div class="spool-results-summary" aria-live="polite">
      Mostrando <strong id="spoolVisibleCount">${filteredSpools.length}</strong> de <strong>${spoolDb.length}</strong> spools cadastrados · Metragem filtrada: <strong>${formatSpoolMeters(filteredLength, '0 m')}</strong> (${filteredLengthCount}/${filteredSpools.length} medidos)
    </div>

    <!-- BANNER SE A ABA DE INSTALADOS HOJE ESTIVER ATIVA -->
    ${spoolListFilter === 'installed_today' ? `
      <div class="spool-installed-today-banner">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div>
            <div style="display:flex; align-items:center; gap:8px;">
              <span class="spool-pulse-beacon"></span>
              <h3 style="margin:0; font-size:16px; font-weight:800; color:#10b981;">
                🟢 TUBOS INSTALADOS NO DIA (${installedToday.length} tubos · ${formatSpoolMeters(installedTodayLength, '0 m')})
              </h3>
            </div>
            <p style="margin:4px 0 0; font-size:12px; color:#94a3b8;">
              Avanço físico em <strong>${new Date(filterDate + 'T12:00:00').toLocaleDateString('pt-BR')}</strong> · ${sectorMeta.name} (${spoolActiveDh}).
            </p>
          </div>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <label style="font-size:12px; font-weight:700; color:#cbd5e1; display:flex; align-items:center; gap:6px;">
              📅 Data:
              <input type="date" value="${filterDate}" onchange="spoolSetSelectedDate(this.value)" class="spool-date-input">
            </label>
            <button type="button" class="button button-outline compact" onclick="spoolQuickFilterDay('${todayStr}', 'installed')">Hoje</button>
            <button type="button" class="button button-outline compact" onclick="spoolQuickFilterDay('${new Date(Date.now() - 86400000).toISOString().slice(0, 10)}', 'installed')">Ontem</button>
            <button type="button" class="button button-green compact" onclick="spoolCopyDailyReport('${filterDate}')" title="Copiar fechamento de instalados">
              📋 Copiar Fechamento (${installedToday.length})
            </button>
            <button type="button" class="button button-outline compact" onclick="spoolCopyFilteredReport()" style="background:#ffffff; color:#065f46; border-color:#86efac; font-weight:700;" title="Copiar lista com os filtros atuais">
              📋 Copiar Filtro (${filteredSpools.length})
            </button>
            <button type="button" class="button button-dark compact" onclick="spoolOpenReportPDF('daily')" style="font-weight:800; display:inline-flex; align-items:center; gap:6px;">
              📄 Relatório PDF
            </button>
          </div>
        </div>
      </div>
    ` : ''}

    <!-- BANNER SE A ABA DE RECEBIDOS HOJE ESTIVER ATIVA -->
    ${spoolListFilter === 'received_today' ? `
      <div class="spool-installed-today-banner" style="background:linear-gradient(135deg, #fefce8, #fef08a); border:1.5px solid #ca8a04; color:#713f12; box-shadow:0 4px 15px rgba(202,138,4,0.15);">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div>
            <div style="display:flex; align-items:center; gap:8px;">
              <span class="spool-pulse-beacon" style="background:#eab308; box-shadow:0 0 0 0 rgba(234,179,8,0.7);"></span>
              <h3 style="margin:0; font-size:16px; font-weight:800; color:#854d0e;">
                🟡 TUBOS RECEBIDOS NO DIA (${receivedToday.length} peças · ${formatSpoolMeters(receivedTodayLength, '0 m')})
              </h3>
            </div>
            <p style="margin:4px 0 0; font-size:12px; color:#854d0e;">
              Peças descarregadas e conferidas em <strong>${formatSpoolDateDisplay(filterDate)}</strong> · ${sectorMeta.name} (${spoolActiveDh}).
            </p>
          </div>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <label style="font-size:12px; font-weight:700; color:#854d0e; display:flex; align-items:center; gap:6px;">
              📅 Data:
              <input type="date" value="${filterDate}" onchange="spoolSetSelectedDate(this.value, true)" class="spool-date-input" style="background:#ffffff; color:#0f172a; border-color:#ca8a04;">
            </label>
            <button type="button" class="button button-outline compact" style="color:#854d0e; border-color:#ca8a04; background:#ffffff; font-weight:700;" onclick="spoolQuickFilterDay('${todayStr}', 'received')">Hoje</button>
            <button type="button" class="button button-outline compact" style="color:#854d0e; border-color:#ca8a04; background:#ffffff; font-weight:700;" onclick="spoolQuickFilterDay('${new Date(Date.now() - 86400000).toISOString().slice(0, 10)}', 'received')">Ontem</button>
            <button type="button" class="button compact" onclick="spoolCopyReceivedDailyReport('${filterDate}')" style="background:#ca8a04; color:#ffffff; font-weight:800; border:none;" title="Copiar relatório de recebidos do dia">
              📋 Copiar Recebidos (${receivedToday.length})
            </button>
            <button type="button" class="button button-outline compact" onclick="spoolCopyFilteredReport()" style="color:#854d0e; border-color:#ca8a04; background:#ffffff; font-weight:700;" title="Copiar lista com os filtros atuais">
              📋 Copiar Filtro (${filteredSpools.length})
            </button>
          </div>
        </div>
      </div>
    ` : ''}

    <!-- BANNER SE A ABA DE REPROVADOS ESTIVER ATIVA -->
    ${spoolListFilter === 'rejected' ? `
      <div class="spool-installed-today-banner" style="background:linear-gradient(135deg, #fef2f2, #fee2e2); border:1.5px solid #ef4444; color:#991b1b; box-shadow:0 4px 15px rgba(239,68,68,0.15);">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div>
            <div style="display:flex; align-items:center; gap:8px;">
              <span class="spool-pulse-beacon" style="background:#dc2626; box-shadow:0 0 0 0 rgba(220,38,38,0.7);"></span>
              <h3 style="margin:0; font-size:16px; font-weight:800; color:#991b1b;">
                🔴 TUBULAÇÕES REPROVADAS / QUARENTENA (${rejectedCount} peças)
              </h3>
            </div>
            <p style="margin:4px 0 0; font-size:12px; color:#b91c1c;">
              Peças bloqueadas por duplicidade de fábrica, dimensional ou defeito de solda · ${sectorMeta.name} (${spoolActiveDh}).
            </p>
          </div>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <button type="button" class="button button-outline compact" onclick="spoolClearAllFilters()" style="color:#991b1b; border-color:#fca5a5; background:#ffffff; font-weight:700;">
              ✕ Ver Todos os Spools
            </button>
            <button type="button" class="button button-green compact" onclick="spoolCopyFilteredReport()" title="Copiar lista de reprovados">
              📋 Copiar Lista (${filteredSpools.length})
            </button>
          </div>
        </div>
      </div>
    ` : ''}

    <div id="spoolSearchResults">
      ${spoolRenderSearchResults(renderedSpools, filterDate, renderPageMeta)}
    </div>

    <!-- BARRA FLUTUANTE DE AÇÕES EM MASSA (EXCLUSÃO E STATUS EM LOTE) -->
    <div id="spoolBatchBar" class="batch-checklist-bar" style="display:none;">
      <div class="batch-bar-info">
        <span id="spoolBatchCount">0 spool(s) selecionado(s)</span>
      </div>
      <div class="batch-bar-actions">
        <button type="button" class="button compact" style="background:#059669; color:#ffffff; font-weight:700; border:none; height:32px; padding:4px 12px; border-radius:6px; cursor:pointer;" onclick="spoolCopySelectedSpools()" title="Copiar spools selecionados para WhatsApp">
          📋 Copiar Marcados
        </button>
        <button type="button" class="button compact" style="background:#2563eb; color:#ffffff; font-weight:800; border:none; height:32px; padding:4px 12px; border-radius:6px; cursor:pointer;" onclick="spoolOpenBulkEdit()" title="Alterar diâmetro e outros dados dos spools selecionados">
          ✏️ Editar Selecionados
        </button>
        <button type="button" class="button compact" style="background:#0f766e; color:#ffffff; font-weight:800; border:none; height:32px; padding:4px 12px; border-radius:6px; cursor:pointer;" onclick="spoolOpenBulkDates()" title="Alterar datas de recebimento, instalação, reprovação ou devolução dos spools selecionados">
          📅 Alterar Datas
        </button>
        <button type="button" class="button compact" style="background:#dc2626; color:#ffffff; font-weight:800; border:none; height:32px; padding:4px 14px; border-radius:6px; cursor:pointer;" onclick="spoolBulkDelete()">
          🔒 Excluir Selecionados
        </button>
        <button type="button" class="button compact" onclick="spoolBulkReject()" style="background:#b91c1c; color:#ffffff; font-weight:800; border:none; height:32px; padding:4px 12px; border-radius:6px; cursor:pointer;">
          🔴 Reprovar
        </button>
        <button type="button" class="button compact" onclick="spoolBulkReturn()" style="background:#ea580c; color:#ffffff; font-weight:800; border:none; height:32px; padding:4px 12px; border-radius:6px; cursor:pointer;">
          ↩️ Devolvido
        </button>
        <button type="button" class="button button-outline compact" onclick="spoolBulkSetStatus('not-started')" style="background:rgba(255,255,255,0.12); color:#ffffff; border-color:rgba(255,255,255,0.4);">
          ⚪ Pendente
        </button>
        <button type="button" class="button button-outline compact" onclick="spoolBulkSetStatus('received')" style="background:rgba(255,255,255,0.12); color:#ffffff; border-color:rgba(255,255,255,0.4);">
          🟡 Recebido
        </button>
        <button type="button" class="button button-green compact" onclick="spoolBulkSetStatus('installed')">
          🟢 Instalado
        </button>
        <button type="button" class="button button-outline compact" onclick="spoolClearSelection()" style="background:rgba(255,255,255,0.12); color:#ffffff; border-color:rgba(255,255,255,0.3);">
          Desmarcar
        </button>
      </div>
    </div>
  `;

  hydrateIcons(app);
  spoolUpdateSelection();
  if (!spoolAutoSpoolsSynced) {
    spoolEnsureProjectSpoolsLoaded();
  }
}

function spoolRenderSectorMap(items, sectors) {
  const progressItems = spoolFilterProgressScope(items);
  if (!progressItems.length || !sectors.length) return '';

  const statusTotals = (list) => ({
    installed: list.filter(item => item.status === 'installed').length,
    received: list.filter(item => item.status === 'received').length,
    pending: list.filter(item => item.status === 'not-started').length,
    rejected: list.filter(item => item.status === 'rejected').length,
    returned: list.filter(item => item.status === 'returned').length,
    installedLength: spoolSumLength(list.filter(item => item.status === 'installed')),
    pendingLength: spoolSumLength(list.filter(item => item.status === 'not-started')),
    totalLength: spoolSumLength(list)
  });
  const cardMarkup = (sector, list, isOverview = false) => {
    const stats = statusTotals(list);
    const progress = list.length ? Math.round((stats.installed / list.length) * 100) : 0;
    const sectorId = isOverview ? 'all' : sector.id;
    const isActive = isOverview
      ? (spoolActiveSector === 'all' && !spoolMultiFilters.sector.length)
      : (spoolActiveSector === sectorId || spoolMultiFilters.sector.includes(sectorId));
    const title = isOverview ? 'Visão geral' : sector.name;
    const iconText = isOverview ? '🌐' : (sector.icon || '📍');
    const statusButton = (status, count, label, cssClass) => {
      const normalizedStatus = status === 'pending' ? 'not-started' : status;
      const isStatusActive = isActive && (
        spoolStatusFilter.includes(normalizedStatus) || (normalizedStatus === 'not-started' && spoolStatusFilter.includes('pending'))
      );
      return `
        <button type="button" class="${cssClass}${isStatusActive ? ' is-active-status' : ''}"
          data-sector="${esc(sectorId)}" data-status="${esc(normalizedStatus)}"
          onclick="spoolOpenSectorMapStatus(this.dataset.sector, this.dataset.status)"
          aria-label="Abrir ${count} ${esc(label)} de ${esc(title)}" title="Ver ${esc(label)} de ${esc(title)}" ${count ? '' : 'disabled'}>
          <span aria-hidden="true">●</span> ${count} ${esc(label)}
        </button>
      `;
    };
    return `
      <article class="spool-map-card${isActive ? ' is-active' : ''}" aria-label="${esc(title)}">
        <button type="button" class="spool-map-card-main" data-sector="${esc(sectorId)}"
          onclick="spoolOpenSectorMapStatus(this.dataset.sector, 'all')" aria-pressed="${isActive}"
          title="Abrir todos os spools de ${esc(title)}">
          <span class="spool-map-card-head">
            <span class="spool-map-card-title"><span aria-hidden="true">${iconText}</span> ${esc(title)}</span>
            <strong>${stats.installed}/${list.length}</strong>
          </span>
          <span class="spool-map-progress" aria-label="${progress}% instalado"><i style="width:${progress}%"></i></span>
          <span class="spool-map-progress-label">${progress}% instalado</span>
          <span class="spool-map-progress-label">${formatSpoolMeters(stats.installedLength, '0 m')} instalados · ${formatSpoolMeters(stats.pendingLength, '0 m')} pendentes · ${formatSpoolMeters(stats.totalLength, '0 m')} total</span>
        </button>
        <div class="spool-map-statuses" aria-label="Abrir peças por status">
          ${statusButton('installed', stats.installed, 'instalados', 'installed')}
          ${statusButton('received', stats.received, 'recebidos', 'received')}
          ${statusButton('pending', stats.pending, 'pendentes', 'pending')}
          ${stats.rejected ? statusButton('rejected', stats.rejected, 'reprovados', 'rejected') : ''}
          ${stats.returned ? statusButton('returned', stats.returned, 'devolvidos', 'returned') : ''}
        </div>
      </article>
    `;
  };

  const sectorCards = sectors.map(sector => ({
    sector,
    items: progressItems.filter(item => spoolResolveCanonicalSector(item.area, item.sectorName).id === sector.id)
  })).filter(entry => entry.items.length);

  const dhScopeLabel = spoolMultiFilters.dh.length === 1
    ? spoolMultiFilters.dh[0]
    : spoolMultiFilters.dh.length > 1
      ? spoolMultiFilters.dh.join(', ')
      : (spoolActiveDh === 'ALL' ? 'Todos os Data Halls' : spoolActiveDh);

  return `
    <section class="spool-visual-map" aria-labelledby="spoolVisualMapTitle">
      <div class="spool-map-heading">
        <div>
          <span class="spool-map-eyebrow">VISÃO DA OBRA</span>
          <h3 id="spoolVisualMapTitle">Mapa visual por setor</h3>
        </div>
        <span class="spool-map-scope">${esc(dhScopeLabel)} · ${progressItems.length} spools</span>
      </div>
      <div class="spool-map-context"><strong>Avanço calculado em:</strong> ${esc(spoolProgressScopeLabel())}</div>
      <div class="spool-map-grid">
        ${cardMarkup({ id: 'all', name: 'Visão geral', icon: '🌐' }, progressItems, true)}
        ${sectorCards.map(entry => cardMarkup(entry.sector, entry.items)).join('')}
      </div>
      <p class="spool-map-help">Toque no quadro para abrir o setor ou diretamente em um status para listar as peças. Filtros de status e data não alteram o percentual geral.</p>
    </section>
  `;
}

/* ==========================================================================
   RENDERIZAÇÃO DOS QUADRADOS DOS TUBOS
   ========================================================================== */
function spoolRenderPagination(meta = {}) {
  const page = Number(meta.page || 1);
  const totalPages = Number(meta.totalPages || 1);
  const isShowingAll = spoolCustomPageSize === -1;
  if (totalPages <= 1 && !isShowingAll) return '';

  const pageButtons = [];
  if (totalPages > 1 && totalPages <= 7) {
    for (let p = 1; p <= totalPages; p++) {
      pageButtons.push(`
        <button type="button" class="button ${p === page ? 'button-green' : 'button-outline'} compact"
          onclick="spoolSetRenderPage(${p})" style="min-width:32px; padding:0 8px; font-weight:800; font-size:11px;"
          title="Ir para página ${p}">${p}</button>
      `);
    }
  }

  return `
    <nav class="spool-pagination" aria-label="Paginas da lista de spools" style="display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;margin:12px 0;padding:10px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:9px;box-shadow:0 1px 4px rgba(0,0,0,0.03);">
      ${!isShowingAll ? `
        <button type="button" class="button button-outline compact" onclick="spoolSetRenderPage(${page - 1})" ${page <= 1 ? 'disabled' : ''} style="font-weight:700;">◀ Anterior</button>
        ${pageButtons.join('')}
        <strong style="font-size:12px;color:#334155;padding:0 6px;">${meta.start}-${meta.end} de ${meta.total} &middot; Pagina ${page}/${totalPages}</strong>
        <button type="button" class="button button-outline compact" onclick="spoolSetRenderPage(${page + 1})" ${page >= totalPages ? 'disabled' : ''} style="font-weight:700;">Próxima ▶</button>
      ` : `
        <strong style="font-size:12px;color:#166534;font-weight:800;padding:0 6px;">Exibindo todos os ${meta.total} spools nesta mesma tela &middot; Pagina 1/1</strong>
      `}
      <div style="margin-left:8px; display:inline-flex; align-items:center; gap:6px; border-left:1px solid #cbd5e1; padding-left:10px;">
        <span style="font-size:11px;font-weight:700;color:#64748b;">Exibir:</span>
        <button type="button" class="button compact ${!isShowingAll && (spoolCustomPageSize === 0 || spoolCustomPageSize === 160) ? 'button-green' : 'button-outline'}" onclick="spoolSetCustomPageSize(160)" style="font-size:11px;padding:2px 8px;font-weight:800;" title="Exibir 160 spools por página">160</button>
        <button type="button" class="button compact ${spoolCustomPageSize === 300 ? 'button-green' : 'button-outline'}" onclick="spoolSetCustomPageSize(300)" style="font-size:11px;padding:2px 8px;font-weight:800;" title="Exibir 300 spools por página">300</button>
        <button type="button" class="button compact ${isShowingAll ? 'button-green' : 'button-outline'}" onclick="spoolSetCustomPageSize(-1)" style="font-size:11px;padding:2px 8px;font-weight:800;" title="Exibir todos os spools filtrados em uma única página">👁️ Todos (${meta.total})</button>
      </div>
    </nav>
  `;
}

function spoolSetRenderPage(page) {
  spoolRenderPage = Math.max(1, Number(page) || 1);
  renderSpools();
  requestAnimationFrame(() => document.getElementById('spoolSearchResults')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
}

function spoolRenderSearchResults(list, filterDate, pageMeta = {}) {
  const sectorMeta = spoolGetSectorMeta(spoolActiveSector, spoolDb);
  return `
    ${spoolRenderPagination(pageMeta)}
    <!-- 6. QUADRADOS DOS TUBOS COM TODAS AS TAGS VISIVEIS -->
    <div class="spool-tube-grid-wrap">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; flex-wrap:wrap; gap:8px;">
        <div style="display:flex; align-items:center; gap:10px;">
          <strong style="color:#0f172a; font-size:15px; display:flex; align-items:center; gap:6px;">
            <span>${sectorMeta.icon}</span> MAPA DOS TUBOS · ${sectorMeta.name} (${spoolActiveDh === 'ALL' ? 'Todos os DHs' : spoolActiveDh})
          </strong>
          <button type="button" onclick="spoolToggleMapCollapse()" style="background:#f1f5f9; border:1px solid #cbd5e1; border-radius:6px; padding:4px 10px; cursor:pointer; font-size:12px; font-weight:700; color:#475569; display:flex; align-items:center; gap:4px;" title="${spoolMapCollapsed ? 'Expandir mapa visual' : 'Recolher mapa visual'}">
            ${spoolMapCollapsed ? '▼ Expandir Mapa' : '▲ Recolher Mapa'}
          </button>
        </div>
        <div style="display:flex; gap:12px; font-size:11px; font-weight:800; color:#475569; align-items:center;">
          <span style="display:flex; align-items:center; gap:4px;"><i style="width:12px; height:12px; border-radius:3px; background:#ffffff; border:2px solid #cbd5e1; display:inline-block;"></i> Pendente</span>
          <span style="display:flex; align-items:center; gap:4px;"><i style="width:12px; height:12px; border-radius:3px; background:#fef3c7; border:2px solid #f59e0b; display:inline-block;"></i> Recebido</span>
          <span style="display:flex; align-items:center; gap:4px;"><i style="width:12px; height:12px; border-radius:3px; background:#ecfdf5; border:2px solid #10b981; display:inline-block;"></i> Instalado</span>
          <span style="display:flex; align-items:center; gap:4px;"><i style="width:12px; height:12px; border-radius:3px; background:#fef2f2; border:2px solid #ef4444; display:inline-block;"></i> Reprovado</span>
          <span style="display:flex; align-items:center; gap:4px;"><i style="width:12px;height:12px;border-radius:3px;background:#fff7ed;border:2px solid #f97316;display:inline-block;"></i> Devolvido</span>
        </div>
      </div>

      ${spoolMapCollapsed ? `
        <div class="spool-map-collapsed-banner" onclick="spoolToggleMapCollapse()" style="background:#f1f5f9; border:1.5px dashed #94a3b8; border-radius:10px; padding:14px 20px; text-align:center; cursor:pointer; color:#64748b; font-weight:700; font-size:13px;">
          📦 Mapa visual recolhido · ${list.length} spools no filtro atual · <span style="color:#0284c7; text-decoration:underline;">Clique para expandir</span>
        </div>
      ` : spoolRenderTubeSquares(list, filterDate)}
    </div>

    <!-- 7. TABELA OPERACIONAL COM TAGS EM ALTO CONTRASTE E COLUNA DATA HALL (DH) -->
    ${spoolRenderTubeTable(list, filterDate)}
    ${spoolRenderPagination(pageMeta)}
  `;
}

function spoolRenderTubeSquares(list, filterDate) {
  if (!list.length) {
    return `
      <div style="text-align:center; padding:36px 16px; background:#f8fafc; border-radius:10px; border:1px dashed #cbd5e1;">
        <span style="font-size:28px; display:block; margin-bottom:8px;">📦</span>
        <strong style="color:#0f172a; font-size:14px; display:block;">Nenhum spool encontrado com os filtros selecionados.</strong>
        <p style="color:#64748b; font-size:12px; margin:6px 0 14px;">Você possui ${spoolDb.length} spools cadastrados. Ajuste os filtros acima ou clique em "Mostrar Meus Spools".</p>
        <div style="display:flex; justify-content:center; gap:8px;">
          <button type="button" class="button button-green compact" onclick="spoolShowAllMySpools()">👁️ Mostrar Meus ${spoolDb.length} Spools</button>
          <button type="button" class="button button-outline compact" onclick="spoolClearAllFilters()">Limpar Filtros</button>
        </div>
      </div>
    `;
  }

  return `
    <div class="spool-tube-grid">
      ${list.map(spool => {
    const isStraight = spool.type === 'straight';
    const isValve = spool.type === 'valve';
    const isInst = spool.status === 'installed';
    const isRec = spool.status === 'received';
    const isRej = spool.status === 'rejected';
    const isReturned = spool.status === 'returned';
    const statusClass = isInst ? 'status-installed' : (isRec ? 'status-received' : (isRej ? 'status-rejected' : (isReturned ? 'status-returned' : 'status-pending')));
    const typeClass = isValve ? 'is-valve' : (isStraight ? 'is-straight' : 'is-branch');

    const cardRecInfo = spool.receivedDate ? `\n• Recebido em: ${formatSpoolDateDisplay(spool.receivedDate)}${spool.receivedAt ? ` às ${formatSpoolTime(spool.receivedAt)}` : ''}${spool.receivedBy ? ` (${spool.receivedBy})` : ''}` : '';
    const cardInstInfo = spool.installedDate ? `\n• Instalado em: ${formatSpoolDateDisplay(spool.installedDate)}${spool.installedAt ? ` às ${formatSpoolTime(spool.installedAt)}` : ''}${spool.installedBy ? ` (${spool.installedBy})` : ''}` : '';
    const cardRejInfo = spool.rejectedDate ? `\n• Reprovado em: ${formatSpoolDateDisplay(spool.rejectedDate)}${spool.rejectedReason ? ` (Motivo: ${spool.rejectedReason})` : ''}${spool.rejectedBy ? ` por ${spool.rejectedBy}` : ''}` : '';
    const cardReturnInfo = spool.returnedDate ? `\n• Devolvido em: ${formatSpoolDateDisplay(spool.returnedDate)}${spool.returnedReason ? ` (Motivo: ${spool.returnedReason})` : ''}${spool.returnedBy ? ` por ${spool.returnedBy}` : ''}` : '';

    const isSelected = spoolSelectedIds.has(spool.id);
    return `
          <div class="spool-tube-card ${typeClass} ${statusClass}${isSelected ? ' is-selected' : ''}" data-spool-id="${esc(spool.id)}" onclick="spoolHandleTubeTap('${spool.id}', event)" title="Spool ${esc(spoolDisplayNumber(spool))} (${esc(spool.dh || '')})${spoolLengthText(spool, '\n• Comprimento: ')}${cardRecInfo}${cardInstInfo}${cardRejInfo}${cardReturnInfo}\nClique para ${spoolMultiSelectMode ? 'marcar/desmarcar' : (spoolSafeTapMode ? 'abrir menu de ações' : 'alternar status')} ou no 📅 para ver/editar datas">
            ${spoolMultiSelectMode ? `<input type="checkbox" class="spool-card-select-check" ${isSelected ? 'checked' : ''} onclick="event.stopPropagation(); spoolToggleCardSelection('${spool.id}')" aria-label="Selecionar spool ${esc(spoolDisplayNumber(spool))}">` : ''}
            <div class="tube-header">
              <span style="font-size:10px; font-weight:800; padding:2px 6px; border-radius:4px; ${isValve ? 'background:#fef3c7; color:#b45309;' : (isStraight ? 'background:#f3e8ff; color:#7e22ce;' : 'background:#e0f2fe; color:#0369a1;')}">
                ${isValve ? '🔘 VÁLVULA' : (isStraight ? '📏 RETO' : '📐 DERIV')}
              </span>
              <div style="display:flex; align-items:center; gap:6px;">
                <span style="font-size:11px; font-weight:800; color:#64748b;">${esc(spool.diameter || '')}</span>
                ${spoolLengthMeters(spool) !== null ? `<span style="font-size:10px; font-weight:900; color:#166534; background:#dcfce7; padding:1px 4px; border-radius:4px;">${formatSpoolMeters(spoolLengthMeters(spool))}</span>` : ''}
                <button type="button" onclick="event.stopPropagation(); spoolOpenTrackingModal('${spool.id}')" title="Ver datas exatas de recebimento e montagem" style="background:#f1f5f9; border:1px solid #cbd5e1; border-radius:4px; cursor:pointer; font-size:10px; padding:2px 4px; line-height:1; display:flex; align-items:center;">
                  📅
                </button>
              </div>
            </div>

            <!-- NÚMERO DA TAG EM ALTO CONTRASTE TOTAL -->
            <span class="tube-tag">${esc(spool.number)}</span>
            ${spool.part ? `<span class="spool-part-badge" style="display:block; font-size:8px; font-weight:800; text-align:center; margin-top:2px; color:#7c3aed; background:#f3e8ff; border-radius:4px; padding:1px 4px;">${esc(spool.part)}</span>` : ''}
            ${spool.notes ? `<span style="display:block; font-size:8px; text-align:center; color:#64748b; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%; margin-top:1px;" title="${esc(spool.notes)}">📝</span>` : ''}

            <div class="tube-foot" style="display:flex; flex-direction:column; gap:2px; font-size:10px; line-height:1.2; width:100%; text-align:center;">
              ${isInst ? `
                <div style="color:#065f46; font-weight:800; display:flex; align-items:center; justify-content:center; gap:3px;">
                  <span>🟢 Inst:</span> <span>${formatSpoolDateShort(spool.installedDate)}${spool.installedAt ? ` ${formatSpoolTime(spool.installedAt)}` : ''}</span>
                </div>
                ${spool.receivedDate ? `
                  <div style="color:#b45309; font-weight:700; font-size:9px; opacity:0.95;">
                    🟡 Rec: ${formatSpoolDateShort(spool.receivedDate)}${spool.receivedAt ? ` ${formatSpoolTime(spool.receivedAt)}` : ''}
                  </div>
                ` : ''}
              ` : (isRec ? `
                <div style="color:#b45309; font-weight:800; display:flex; align-items:center; justify-content:center; gap:3px;">
                  <span>🟡 Rec:</span> <span>${formatSpoolDateShort(spool.receivedDate)}${spool.receivedAt ? ` ${formatSpoolTime(spool.receivedAt)}` : ''}</span>
                </div>
              ` : (isRej ? `
                <div class="tube-status-line is-rejected">
                  <span>🔴 Reprov:</span> <span>${formatSpoolDateShort(spool.rejectedDate || spool.installedDate || spool.receivedDate)}</span>
                </div>
                ${spool.rejectedReason ? `<small class="tube-status-reason is-rejected" title="${esc(spool.rejectedReason)}">${esc(spool.rejectedReason)}</small>` : ''}
              ` : (isReturned ? `
                <div class="tube-status-line is-returned"><span>↩️ Devolvido:</span><span>${formatSpoolDateShort(spool.returnedDate)}</span></div>
                ${spool.returnedReason ? `<small class="tube-status-reason is-returned" title="${esc(spool.returnedReason)}">${esc(spool.returnedReason)}</small>` : ''}
              ` : `
                <div style="color:#64748b; font-weight:700;">⚪ Pendente</div>
              `)))}
            </div>
          </div>
        `;
  }).join('')}
    </div>
  `;
}

/* ==========================================================================
   RENDERIZAÇÃO DA TABELA OPERACIONAL
   - Tags 100% visíveis com estilo pill contrastante (preto/azul/verde)
   - Campo Data Hall (DH) explícito em coluna dedicada
   ========================================================================== */
function spoolRenderTubeTable(list, filterDate) {
  return `
    <section class="panel" style="margin-top:16px; background:#ffffff; border:1.5px solid #cbd5e1; border-radius:12px; overflow:hidden; box-shadow:0 4px 12px rgba(0,0,0,0.04);">
      <div class="panel-head" style="justify-content:space-between; flex-wrap:wrap; gap:10px; background:#f8fafc; padding:14px 18px; border-bottom:1px solid #e2e8f0;">
        <div style="display:flex; align-items:center; gap:8px;">
          <strong style="font-size:15px; color:#0f172a; font-weight:800;">
            📋 Lista de Spools & Apontamento (${list.length} exibidos de ${spoolDb.length} totais)
          </strong>
        </div>
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <button type="button" class="button button-outline compact" onclick="spoolCopyFilteredReport()" style="font-weight:800; color:#0f172a; background:#ffffff;" title="Copiar todos os ${list.length} spools da lista para WhatsApp">
            ${icon('clipboard')} Copiar Lista (${list.length})
          </button>
          <button type="button" class="button button-green compact" onclick="spoolOpenExportModal()" style="font-weight:800;" title="Abrir opções de download da planilha">
            ${icon('download')} Baixar Planilha
          </button>
          ${(spoolHasStatusFilter() || spoolHasMultiFilters() || spoolDateFilterMode !== 'all' || spoolTypeFilter !== 'all' || spoolDiameterFilter !== 'all' || spoolListFilter !== 'all' || Boolean(spoolSearchTerm) || spoolActiveSector !== 'all' || spoolActiveSubArea !== 'all' || spoolActiveDh !== 'ALL') ? `
            <button type="button" class="button button-outline compact" onclick="spoolExportUpdatedSpreadsheet('filtered')" style="font-weight:800; color:#0f172a;" title="Baixar apenas os ${list.length} spools visíveis com os filtros atuais">
              ${icon('download')} Baixar Filtrados (${list.length})
            </button>
            <button type="button" class="button button-outline compact" onclick="spoolExportUpdatedSpreadsheet('all')" style="font-weight:800; color:#047857;" title="Baixar todos os ${spoolDb.length} spools sem nenhum filtro">
              ${icon('download')} Baixar Tudo (${spoolDb.length})
            </button>
          ` : `
            <button type="button" class="button button-outline compact" onclick="spoolExportUpdatedSpreadsheet('all')" style="font-weight:800; color:#0f172a;" title="Baixar todos os ${spoolDb.length} spools da obra em Excel">
              ${icon('download')} Baixar Completa (${spoolDb.length})
            </button>
          `}
          <span style="font-size:12px; color:#64748b;">
            Marque as linhas para <strong>editar em massa</strong>, <strong>alterar datas</strong>, mudar o status ou excluir.
          </span>
        </div>
      </div>

      <!-- BANNER DE AÇÕES EM MASSA NA TABELA -->
      <div id="spoolTableBatchBanner" style="display:none; background:#fee2e2; border-bottom:1.5px solid #fca5a5; padding:10px 18px; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
        <div style="display:flex; align-items:center; gap:10px;">
          <span id="spoolBannerCount" style="font-weight:800; color:#991b1b; font-size:13px;">
            ✓ 0 spool(s) selecionado(s)
          </span>
          <button type="button" class="button button-outline compact" onclick="spoolClearSelection()" style="height:26px; font-size:11px; padding:2px 8px; color:#991b1b; border-color:#fca5a5; background:#ffffff;">
            Desmarcar todos
          </button>
        </div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <button type="button" class="button compact" onclick="spoolCopySelectedSpools()" style="background:#059669; color:#ffffff; font-weight:700; border:none; height:30px; padding:4px 12px; border-radius:6px; cursor:pointer; font-size:12px;" title="Copiar spools marcados para WhatsApp">
            📋 Copiar Marcados
          </button>
          <button type="button" class="button compact" onclick="spoolOpenBulkEdit()" style="background:#2563eb; color:#ffffff; font-weight:800; border:none; height:30px; padding:4px 12px; border-radius:6px; cursor:pointer; font-size:12px;" title="Alterar diâmetro e outros dados dos spools marcados">
            ✏️ Editar Selecionados
          </button>
          <button type="button" class="button compact" onclick="spoolOpenBulkDates()" style="background:#0f766e; color:#ffffff; font-weight:800; border:none; height:30px; padding:4px 12px; border-radius:6px; cursor:pointer; font-size:12px;" title="Alterar datas de recebimento, instalação, reprovação ou devolução dos spools marcados">
            📅 Alterar Datas
          </button>
          <button type="button" class="button compact" onclick="spoolBulkDelete()" style="background:#dc2626; color:#ffffff; font-weight:800; border:none; height:30px; padding:4px 14px; border-radius:6px; cursor:pointer; font-size:12px;">
            🔒 Excluir Selecionados
          </button>
          <button type="button" class="button compact" onclick="spoolBulkReject()" style="background:#dc2626; color:#ffffff; font-weight:800; border:none; height:30px; padding:4px 12px; border-radius:6px; cursor:pointer; font-size:12px;">
            🔴 Marcar Reprovado
          </button>
          <button type="button" class="button compact" onclick="spoolBulkReturn()" style="background:#ea580c; color:#ffffff; font-weight:800; border:none; height:30px; padding:4px 12px; border-radius:6px; cursor:pointer; font-size:12px;">
            ↩️ Marcar Devolvido
          </button>
          <button type="button" class="button compact" onclick="spoolBulkSetStatus('not-started')" style="background:#475569; color:#ffffff; font-weight:700; border:none; height:30px; padding:4px 10px; border-radius:6px; cursor:pointer; font-size:12px;">
            ⚪ Marcar Pendente
          </button>
          <button type="button" class="button compact" onclick="spoolBulkSetStatus('received')" style="background:#d97706; color:#ffffff; font-weight:700; border:none; height:30px; padding:4px 10px; border-radius:6px; cursor:pointer; font-size:12px;">
            🟡 Marcar Recebido
          </button>
          <button type="button" class="button compact" onclick="spoolBulkSetStatus('installed')" style="background:#059669; color:#ffffff; font-weight:700; border:none; height:30px; padding:4px 10px; border-radius:6px; cursor:pointer; font-size:12px;">
            🟢 Marcar Instalado
          </button>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table" style="width:100%; border-collapse:collapse; background:#ffffff; color:#0f172a;">
          <thead>
            <tr style="background:#f1f5f9; border-bottom:2px solid #cbd5e1;">
              <th style="width:40px; text-align:center; padding:12px 6px;">
                <input type="checkbox" id="selectAllSpools" onchange="spoolToggleSelectAll(this)" title="Selecionar todos os spools da tabela" style="cursor:pointer; width:16px; height:16px;">
              </th>
              <th style="width:160px; padding:12px 14px; font-weight:800; color:#1e293b;">TAG / SPOOL</th>
              <th style="width:110px; padding:12px 14px; font-weight:800; color:#1e293b;">DATA HALL (DH)</th>
              <th style="width:160px; padding:12px 14px; font-weight:800; color:#1e293b;">SETOR</th>
              <th style="width:160px; padding:12px 14px; font-weight:800; color:#1e293b;">CLASSIFICAÇÃO</th>
              <th style="width:90px; padding:12px 14px; font-weight:800; color:#1e293b;">DIÂMETRO</th>
              <th style="width:110px; padding:12px 14px; font-weight:800; color:#166534;">COMPRIMENTO</th>
              <th style="width:110px; padding:12px 14px; font-weight:800; color:#1e293b;">STATUS</th>
              <th style="min-width:240px; text-align:center; padding:12px 14px; font-weight:800; color:#1e293b;">MUDAR STATUS (1 CLIQUE)</th>
              <th style="min-width:130px; padding:12px 14px; font-weight:800; color:#b45309;">🟡 RECEBIDO EM</th>
              <th style="min-width:140px; padding:12px 14px; font-weight:800; color:#047857;">🟢 INSTALADO EM</th>
            </tr>
          </thead>
          <tbody>
            ${list.length ? list.map(s => {
    const isReceived = s.status === 'received';
    const isInstalled = s.status === 'installed';
    const isRejected = s.status === 'rejected';
    const isReturned = s.status === 'returned';
    const sector = SPOOL_SECTORS[s.area] || { name: s.area || 'Geral' };

    // Estilização robusta inline para garantir 100% de visibilidade e contraste
    const pillBg = isInstalled ? '#059669' : (isReceived ? '#d97706' : (isRejected ? '#dc2626' : (isReturned ? '#ea580c' : '#0f172a')));
    const pillBorder = isInstalled ? '#047857' : (isReceived ? '#b45309' : (isRejected ? '#b91c1c' : (isReturned ? '#c2410c' : '#334155')));

    return `
                <tr style="border-bottom:1px solid #e2e8f0; ${isRejected ? 'background:#fff8f8;' : (isReturned ? 'background:#fff7ed;' : '')}">
                  <td style="text-align:center; padding:10px 6px;">
                    <input type="checkbox" class="spool-select-check" value="${esc(s.id)}" ${spoolSelectedIds.has(s.id) ? 'checked' : ''} onchange="spoolSetSelectionFromCheckbox(this)" style="cursor:pointer; width:16px; height:16px;" title="Selecionar este spool">
                  </td>
                  <td style="padding:10px 14px;">
                    <!-- TAG EM MÁXIMO CONTRASTE TOTAL GARANTIDO -->
                    <span class="spool-tag-pill status-${s.status === 'not-started' ? 'pending' : s.status}"
                          style="display:inline-flex; align-items:center; justify-content:center; font-family:monospace, ui-monospace, sans-serif; font-size:14px; font-weight:900; padding:6px 14px; border-radius:6px; letter-spacing:0.5px; background:${pillBg} !important; color:#ffffff !important; border:1.5px solid ${pillBorder} !important; box-shadow:0 1px 4px rgba(0,0,0,0.25);">
                      ${esc(s.number)}
                    </span>
                    ${s.part ? `<span class="spool-part-badge" style="margin-left:5px; vertical-align:middle;">${esc(s.part)}</span>` : ''}
                  </td>
                  <td style="padding:10px 14px;">
                    <!-- CAMPO DATA HALL (DH) EM DESTAQUE -->
                    <span style="display:inline-block; font-size:12px; font-weight:900; color:#0369a1; background:#e0f2fe; padding:4px 10px; border-radius:6px; border:1.5px solid #bae6fd;">
                      ${esc(normalizeDh(s.dh))}
                    </span>
                  </td>
                  <td style="padding:10px 14px;">
                    <span style="font-size:13px; font-weight:800; color:#0f172a;">${esc(sector.name)}</span>
                    ${s.subArea ? `<small style="display:block; margin-top:3px; color:#92400e; font-weight:700;">${esc(s.subArea)}</small>` : ''}
                  </td>
                  <td style="padding:10px 14px;">
                    ${s.type === 'valve'
        ? '<span class="badge-valve">🔘 VÁLVULA DE PONTA</span>'
        : (s.type === 'straight'
          ? '<span class="badge-straight">📏 TRECHO RETO (LINHA)</span>'
          : '<span class="badge-branch">📐 DERIVAÇÃO</span>')}
                  </td>
                  <td style="padding:10px 14px;">
                    <strong style="font-size:13px; font-weight:800; color:#0f172a;">${esc(s.diameter || '—')}</strong>
                  </td>
                  <td style="padding:10px 14px;">
                    <strong style="font-size:13px; font-weight:900; color:#166534;">${formatSpoolMeters(spoolLengthMeters(s))}</strong>
                  </td>
                  <td style="padding:10px 14px;">
                    ${isInstalled
        ? '<span class="spool-status done"><i></i>Instalado</span>'
        : (isReceived
          ? '<span class="spool-status in-progress"><i></i>Recebido</span>'
          : (isRejected
            ? '<span class="spool-status rejected" style="background:#fee2e2; color:#b91c1c; border:1px solid #fca5a5;"><i></i>🔴 Reprovado</span>'
            : (isReturned
              ? '<span class="spool-status" style="background:#ffedd5; color:#9a3412; border:1px solid #fdba74;"><i></i>↩️ Devolvido</span>'
              : '<span class="spool-status"><i></i>Pendente</span>')))}
                  </td>
                  <td style="text-align:center; padding:10px 14px;">
                    <div class="spool-action-group">
                      <button type="button" class="btn-spool-action btn-received ${isReceived ? 'is-active' : ''}" onclick="spoolSetItemStatus('${s.id}', 'received')" title="Marcar como Recebido na Obra">
                        🟡 Recebido
                      </button>
                      <button type="button" class="btn-spool-action btn-installed ${isInstalled ? 'is-active' : ''}" onclick="spoolSetItemStatus('${s.id}', 'installed')" title="Marcar como Instalado no Dia">
                        🟢 Instalado
                      </button>
                      <button type="button" class="btn-spool-action btn-rejected ${isRejected ? 'is-active' : ''}" onclick="spoolPromptRejectItem('${s.id}')" title="Marcar como Reprovado / Quarentena / Devolução" style="background:${isRejected ? '#dc2626' : '#fee2e2'}; color:${isRejected ? '#ffffff' : '#b91c1c'}; border:1px solid ${isRejected ? '#b91c1c' : '#fca5a5'}; font-weight:800;">
                        🔴 Reprovado
                      </button>
                      <button type="button" class="btn-spool-action ${isReturned ? 'is-active' : ''}" onclick="spoolPromptReturnItem('${s.id}')" title="Registrar devolução do tubo" style="background:${isReturned ? '#ea580c' : '#fff7ed'}; color:${isReturned ? '#ffffff' : '#9a3412'}; border:1px solid ${isReturned ? '#c2410c' : '#fdba74'}; font-weight:800;">
                        ↩️ Devolvido
                      </button>
                      <button type="button" class="btn-spool-action btn-pending" onclick="spoolSetItemStatus('${s.id}', 'not-started')" title="Voltar para Pendente (Desfazer)">
                        ↩️
                      </button>
                      <button type="button" class="btn-spool-action btn-outline" onclick="spoolOpenTrackingModal('${s.id}')" title="Ver histórico completo e editar datas" style="background:#f1f5f9; border:1px solid #cbd5e1; color:#0f172a; padding:4px 6px;">
                        📅
                      </button>
                      <button type="button" class="btn-spool-action btn-delete" onclick="spoolDeleteItem('${s.id}')" title="Excluir este spool permanentemente">
                        🗑️
                      </button>
                    </div>
                  </td>
                  <td style="padding:10px 14px;">
                    ${isRejected ? `
                      <span style="display:inline-block; font-size:12px; font-weight:900; color:#b91c1c; background:#fee2e2; padding:3px 8px; border-radius:6px; border:1.5px solid #fca5a5;">
                        🔴 ${formatSpoolDateDisplay(s.rejectedDate || s.receivedDate)}${s.rejectedAt ? ` <small style="font-weight:700; color:#991b1b;">${formatSpoolTime(s.rejectedAt)}</small>` : ''}
                      </span>
                      ${s.rejectedReason ? `<small style="font-size:10px; color:#b91c1c; font-weight:800; display:block; margin-top:2px;" title="${esc(s.rejectedReason)}">Motivo: ${esc(s.rejectedReason)}</small>` : ''}
                      ${s.rejectedBy ? `<small style="font-size:9.5px; color:#64748b; display:block; margin-top:1px;">Por: ${esc(s.rejectedBy)}</small>` : ''}
                    ` : (isReturned ? `
                      <span style="display:inline-block;font-size:12px;font-weight:900;color:#9a3412;background:#ffedd5;padding:3px 8px;border-radius:6px;border:1.5px solid #fdba74;">
                        ↩️ ${formatSpoolDateDisplay(s.returnedDate)}${s.returnedAt ? ` <small>${formatSpoolTime(s.returnedAt)}</small>` : ''}
                      </span>
                      ${s.returnedReason ? `<small style="font-size:10px;color:#9a3412;font-weight:800;display:block;margin-top:2px;" title="${esc(s.returnedReason)}">Motivo: ${esc(s.returnedReason)}</small>` : ''}
                      ${s.returnedBy ? `<small style="font-size:9.5px;color:#64748b;display:block;margin-top:1px;">Por: ${esc(s.returnedBy)}</small>` : ''}
                    ` : (s.receivedDate ? `
                      <span style="display:inline-block; font-size:12px; font-weight:800; color:#92400e; background:#fef3c7; padding:3px 8px; border-radius:6px; border:1px solid #fcd34d;">
                        🟡 ${formatSpoolDateDisplay(s.receivedDate)}${s.receivedAt ? ` <small style="font-weight:600; color:#b45309;">${formatSpoolTime(s.receivedAt)}</small>` : ''}
                      </span>
                      ${s.receivedBy ? `<small style="font-size:10px; color:#64748b; display:block; margin-top:2px;">Por: ${esc(s.receivedBy)}</small>` : ''}
                    ` : `
                      <span style="font-size:11px; color:#94a3b8; font-weight:600;">—</span>
                    `))}
                  </td>
                  <td style="padding:10px 14px;">
                    ${isRejected || isReturned ? `
                      <span style="display:inline-block; font-size:11px; font-weight:800; color:#b91c1c; background:#fef2f2; padding:3px 8px; border-radius:6px; border:1px dashed #f87171;">
                        ⛔ ${isReturned ? 'DEVOLVIDO / FORA DA OBRA' : 'BLOQUEADO P/ MONTAGEM'}
                      </span>
                    ` : (s.installedDate ? `
                      <span style="display:inline-block; font-size:12px; font-weight:900; color:#047857; background:#f0fdf4; padding:3px 8px; border-radius:6px; border:1px solid #86efac;">
                        🟢 ${formatSpoolDateDisplay(s.installedDate)}${s.installedAt ? ` <small style="font-weight:700; color:#15803d;">${formatSpoolTime(s.installedAt)}</small>` : ''}
                      </span>
                      ${s.installedBy ? `<small style="font-size:10px; color:#166534; font-weight:700; display:block; margin-top:2px;">Por: ${esc(s.installedBy)}</small>` : ''}
                    ` : `
                      <span style="font-size:11px; color:#94a3b8; font-weight:600;">—</span>
                    `)}
                  </td>
                </tr>
              `;
  }).join('') : `
              <tr>
                <td colspan="11" style="text-align:center; padding:36px 16px; color:#64748b; font-size:13px; font-weight:700;">
                  Nenhum spool encontrado com estes filtros. <button type="button" class="button button-green compact" onclick="spoolShowAllMySpools()" style="margin-left:8px;">Ver Todos os ${spoolDb.length} Spools</button>
                </td>
              </tr>
            `}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

/* ==========================================================================
   AÇÕES DO USUÁRIO & MANIPULAÇÃO DE FILTROS
   ========================================================================== */

function spoolSelectSector(sectorId) {
  spoolMultiFilters.sector = !sectorId || sectorId === 'all' ? [] : [sectorId];
  spoolMultiFilters.subarea = [];
  spoolActiveSector = sectorId;
  spoolActiveSubArea = 'all';
  localStorage.setItem('obraflow_spool_active_sector', sectorId);
  localStorage.setItem('obraflow_spool_active_subarea', 'all');
  spoolKeepOnlyVisibleSelection();
  renderSpools();
}

function spoolOpenSectorMapStatus(sectorId, status = 'all') {
  const validStatuses = ['all', 'not-started', 'received', 'installed', 'rejected', 'returned'];
  const nextStatus = validStatuses.includes(status) ? status : 'all';
  const statusLabels = {
    'all': 'todos os spools',
    'not-started': 'pendentes',
    'received': 'recebidos',
    'installed': 'instalados',
    'rejected': 'reprovados',
    'returned': 'devolvidos'
  };

  spoolActiveSector = sectorId || 'all';
  spoolActiveSubArea = 'all';
  spoolMultiFilters.sector = !sectorId || sectorId === 'all' ? [] : [sectorId];
  spoolMultiFilters.subarea = [];
  spoolStatusFilter = nextStatus === 'all' ? [] : [nextStatus];
  spoolDateFilterMode = 'all';
  spoolRenderPage = 1;

  // Preserva apenas o recorte tecnico dos cards Trecho/Ramal/Valvula. Abas de
  // status antigas precisam sair para nao esconder o status que acabou de ser clicado.
  if (!['straight', 'valve', 'branch'].includes(spoolListFilter)) {
    spoolListFilter = 'all';
  }

  localStorage.setItem('obraflow_spool_active_sector', spoolActiveSector);
  localStorage.setItem('obraflow_spool_active_subarea', 'all');
  spoolKeepOnlyVisibleSelection();
  renderSpools();
  requestAnimationFrame(() => {
    document.getElementById('spoolSearchResults')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  const sectorName = spoolActiveSector === 'all'
    ? 'Visão geral'
    : spoolGetSectorMeta(spoolActiveSector, spoolDb).name;
  toast(`${sectorName}: exibindo ${statusLabels[nextStatus]}.`);
}

function spoolSelectDh(dhName) {
  spoolMultiFilters.dh = !dhName || dhName === 'ALL' ? [] : [dhName];
  spoolActiveDh = dhName;
  localStorage.setItem('obraflow_spool_active_dh', dhName);
  spoolKeepOnlyVisibleSelection();
  renderSpools();
}

function spoolHandleSearchInput(input) {
  spoolSearchTerm = input?.value || '';
  spoolKeepOnlyVisibleSelection();

  window.clearTimeout(spoolSearchRenderTimer);
  spoolSearchRenderTimer = window.setTimeout(() => {
    // Atualiza apenas os resultados. Manter o input no DOM evita que o teclado
    // virtual perca o foco a cada algarismo em celulares e tablets.
    const results = document.getElementById('spoolSearchResults');
    if (!results || input !== document.getElementById('spoolSearchInput')) return;
    const filteredSpools = spoolFilterList(spoolDb);
    spoolRenderPage = 1;
    const defaultPageSize = window.innerWidth <= 768 ? SPOOL_MOBILE_PAGE_SIZE : SPOOL_DESKTOP_PAGE_SIZE;
    const pageSize = spoolCustomPageSize === -1 ? Math.max(1, filteredSpools.length) : (spoolCustomPageSize > 0 ? spoolCustomPageSize : defaultPageSize);
    const renderedSpools = filteredSpools.slice(0, pageSize);
    results.innerHTML = spoolRenderSearchResults(renderedSpools, spoolSelectedDate || getLocalDateStr(), {
      page: 1,
      totalPages: Math.max(1, Math.ceil(filteredSpools.length / pageSize)),
      total: filteredSpools.length,
      start: filteredSpools.length ? 1 : 0,
      end: Math.min(pageSize, filteredSpools.length)
    });
    const visibleCount = document.getElementById('spoolVisibleCount');
    if (visibleCount) visibleCount.textContent = filteredSpools.length;
    const tagFeedback = document.getElementById('spoolTagSearchFeedback');
    if (tagFeedback) tagFeedback.innerHTML = spoolRenderTagSearchFeedback(filteredSpools);
  }, 80);
}

function spoolSelectTagSearchResults() {
  if (!spoolIsTagListSearch()) return toast('Digite as tags separadas por vírgulas.', true);

  const matches = spoolFilterList(spoolDb);
  if (!matches.length) return toast('Nenhum spool encontrado para selecionar.', true);

  spoolMultiSelectMode = true;
  spoolSelectedIds = new Set(matches.map(spool => spool.id));
  renderSpools();
  requestAnimationFrame(() => {
    document.getElementById('spoolTableBatchBanner')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  toast(`✓ ${matches.length} spool(s) encontrados e selecionados. Escolha a ação desejada.`);
}

function spoolSetFilter(filterKey) {
  spoolListFilter = filterKey;
  if (['straight', 'valve', 'branch'].includes(filterKey)) spoolMultiFilters.type = [];
  if (filterKey === 'installed_today') {
    spoolDateFilterMode = 'installed';
    spoolStatusFilter = ['installed'];
  } else if (filterKey === 'received_today') {
    spoolDateFilterMode = 'received';
    spoolStatusFilter = ['received', 'installed'];
  } else if (filterKey === 'pending') {
    spoolStatusFilter = ['not-started'];
    spoolDateFilterMode = 'all';
  } else if (filterKey === 'rejected') {
    spoolStatusFilter = ['rejected'];
    spoolDateFilterMode = 'all';
  } else if (filterKey === 'returned') {
    spoolStatusFilter = ['returned'];
    spoolDateFilterMode = 'all';
  } else if (filterKey === 'all') {
    spoolDateFilterMode = 'all';
    spoolStatusFilter = [];
  }
  spoolKeepOnlyVisibleSelection();
  renderSpools();
}

function spoolSetStatusFilter(statusVal) {
  const validStatuses = SPOOL_STATUS_OPTIONS.map(status => status.value);
  spoolStatusFilter = validStatuses.includes(statusVal) ? [statusVal] : [];

  // Os cards de fechamento tambem gravam um recorte de status em
  // spoolListFilter. Ao usar o select principal, esse recorte antigo precisa
  // sair; caso contrario "Todos os Status" continua mostrando, por exemplo,
  // apenas os pendentes. Recortes tecnicos (trecho/valvula/ramal) permanecem.
  if (['pending', 'rejected', 'returned', 'installed_today', 'received_today'].includes(spoolListFilter)) {
    spoolListFilter = 'all';
  }

  spoolKeepOnlyVisibleSelection();
  renderSpools();
}

function spoolToggleStatusFilter(statusVal, checked) {
  const validStatuses = SPOOL_STATUS_OPTIONS.map(status => status.value);
  if (statusVal === 'all') {
    spoolStatusFilter = [];
  } else if (validStatuses.includes(statusVal)) {
    const selected = new Set(spoolStatusFilter);
    if (checked) selected.add(statusVal);
    else selected.delete(statusVal);
    spoolStatusFilter = [...selected];
  }
  if (['pending', 'rejected', 'returned', 'installed_today', 'received_today'].includes(spoolListFilter)) {
    spoolListFilter = 'all';
  }
  spoolKeepOnlyVisibleSelection();
  renderSpools();
  const statusFilter = document.getElementById('spoolFilterStatusSelect');
  if (statusFilter && statusVal !== 'all') statusFilter.open = true;
}

function spoolSetTypeFilter(typeVal) {
  spoolMultiFilters.type = [];
  spoolTypeFilter = typeVal;
  spoolKeepOnlyVisibleSelection();
  renderSpools();
}

function spoolSetDiameterFilter(diaVal) {
  spoolMultiFilters.diameter = [];
  spoolDiameterFilter = diaVal;
  spoolKeepOnlyVisibleSelection();
  renderSpools();
}

function spoolSetDateFilterMode(mode) {
  spoolDateFilterMode = mode;
  spoolKeepOnlyVisibleSelection();
  renderSpools();
  if (mode === 'all') {
    toast('🌐 Exibindo todas as datas');
  } else if (mode === 'activity') {
    toast(`⚡ Filtrando atividade de ${formatSpoolDateDisplay(spoolSelectedDate || getLocalDateStr())}`);
  } else if (mode === 'installed') {
    toast(`🟢 Filtrando instalados de ${formatSpoolDateDisplay(spoolSelectedDate || getLocalDateStr())}`);
  } else if (mode === 'received') {
    toast(`🟡 Filtrando recebidos de ${formatSpoolDateDisplay(spoolSelectedDate || getLocalDateStr())}`);
  } else if (mode === 'rejected') {
    toast(`🔴 Filtrando reprovados de ${formatSpoolDateDisplay(spoolSelectedDate || getLocalDateStr())}`);
  } else if (mode === 'returned') {
    toast(`↩️ Filtrando devolvidos de ${formatSpoolDateDisplay(spoolSelectedDate || getLocalDateStr())}`);
  }
}

function spoolQuickFilterDay(dateStr, mode = 'activity') {
  spoolSelectedDate = dateStr;
  spoolDateFilterMode = mode;
  spoolKeepOnlyVisibleSelection();
  renderSpools();
  toast(`📅 Filtrando por ${formatSpoolDateDisplay(dateStr)}`);
}

function spoolClearDateFilter() {
  spoolDateFilterMode = 'all';
  if (spoolListFilter === 'installed_today' || spoolListFilter === 'received_today' || spoolListFilter === 'rejected' || spoolListFilter === 'returned') {
    spoolListFilter = 'all';
  }
  spoolKeepOnlyVisibleSelection();
  renderSpools();
  toast('Filtro de data desativado (mostrando todas as datas)');
}

function spoolSetSortMode(mode) {
  spoolSortMode = mode || 'status_first';
  localStorage.setItem('obraflow_spool_sort_mode', spoolSortMode);
  spoolRenderPage = 1;
  renderSpools();
  const sortLabels = {
    status_first: 'Instalados primeiro',
    tag_asc: 'Tag crescente (1 → 9)',
    tag_desc: 'Tag decrescente (9 → 1)',
    status_last: 'Pendentes primeiro',
    original: 'Ordem original da planilha'
  };
  toast(`Ordenação: ${sortLabels[spoolSortMode] || spoolSortMode}`);
}

function spoolSetCustomPageSize(size) {
  spoolCustomPageSize = Number(size) || 0;
  localStorage.setItem('obraflow_spool_page_size', String(spoolCustomPageSize));
  spoolRenderPage = 1;
  renderSpools();
  if (spoolCustomPageSize === -1) {
    toast('Exibindo todos os spools em uma única tela.');
  } else {
    toast(`Exibindo ${spoolCustomPageSize || (window.innerWidth <= 768 ? SPOOL_MOBILE_PAGE_SIZE : SPOOL_DESKTOP_PAGE_SIZE)} spools por página.`);
  }
}

function spoolToggleShowAllPages() {
  spoolCustomPageSize = spoolCustomPageSize === -1 ? 0 : -1;
  localStorage.setItem('obraflow_spool_page_size', String(spoolCustomPageSize));
  spoolRenderPage = 1;
  renderSpools();
}

function spoolClearAllFilters() {
  spoolStatusFilter = [];
  spoolMultiFilters = { dh: [], sector: [], subarea: [], type: [], diameter: [] };
  spoolTypeFilter = 'all';
  spoolDiameterFilter = 'all';
  spoolListFilter = 'all';
  spoolDateFilterMode = 'all';
  spoolSearchTerm = '';
  spoolSelectedDate = getLocalDateStr();
  spoolActiveSector = 'all';
  spoolActiveSubArea = 'all';
  spoolActiveDh = 'ALL';
  spoolRenderPage = 1;
  spoolCustomPageSize = 0;
  localStorage.setItem('obraflow_spool_active_sector', 'all');
  localStorage.setItem('obraflow_spool_active_subarea', 'all');
  localStorage.setItem('obraflow_spool_active_dh', 'ALL');
  localStorage.setItem('obraflow_spool_page_size', '0');
  spoolKeepOnlyVisibleSelection();
  renderSpools();
  toast('Filtros redefinidos!');
}

function spoolSelectSubArea(subAreaId) {
  spoolMultiFilters.subarea = !subAreaId || subAreaId === 'all' ? [] : [subAreaId];
  spoolActiveSubArea = subAreaId || 'all';
  localStorage.setItem('obraflow_spool_active_subarea', spoolActiveSubArea);
  spoolKeepOnlyVisibleSelection();
  renderSpools();
}

function spoolToggleSafeTapMode() {
  spoolSafeTapMode = !spoolSafeTapMode;
  localStorage.setItem('obraflow_spool_safe_tap', spoolSafeTapMode ? 'true' : 'false');
  renderSpools();
  if (spoolSafeTapMode) {
    toast('🛡️ Modo Seguro ativado: o toque abre o menu deliberado de ações (sem risco de desmarcar ao rolar no tablet).');
  } else {
    toast('⚡ Modo Rápido ativado: o toque alterna o status diretamente.');
  }
}

function spoolToggleMapCollapse() {
  spoolMapCollapsed = !spoolMapCollapsed;
  localStorage.setItem('obraflow_spool_map_collapsed', spoolMapCollapsed ? 'true' : 'false');
  renderSpools();
}

function spoolToggleMultiSelectMode() {
  spoolMultiSelectMode = !spoolMultiSelectMode;
  if (!spoolMultiSelectMode) {
    spoolSelectedIds.clear();
  }
  renderSpools();
  if (spoolMultiSelectMode) {
    toast('Modo Seleção em Lote ativado! Toque nos spools para marcar.');
  }
}

function spoolToggleCardSelection(spoolId) {
  if (spoolSelectedIds.has(spoolId)) {
    spoolSelectedIds.delete(spoolId);
  } else {
    spoolSelectedIds.add(spoolId);
  }
  spoolUpdateSelection();
}

function spoolSyncCardSelectionUI() {
  document.querySelectorAll('[data-spool-id]').forEach(card => {
    const id = card.dataset.spoolId || '';
    const isSel = spoolSelectedIds.has(id);
    card.classList.toggle('is-selected', isSel);
    const chk = card.querySelector('.spool-card-select-check');
    if (chk) chk.checked = isSel;
  });
}

function spoolSelectAllVisible() {
  const visible = spoolFilterList(spoolDb);
  // Substitui a seleção anterior em vez de somar itens que ficaram escondidos
  // depois da troca de filtro (ex.: reprovados ocultos atrás de "Pendentes").
  spoolSelectedIds.clear();
  visible.forEach(s => spoolSelectedIds.add(s.id));
  spoolUpdateSelection();
  toast(`✓ ${visible.length} spool(s) selecionado(s)!`);
}

function spoolHandleTubeTap(spoolId, event) {
  if (event) event.stopPropagation();

  // 1. Se estiver no Modo Seleção em Lote: apenas seleciona/desmarca o spool
  if (spoolMultiSelectMode) {
    spoolToggleCardSelection(spoolId);
    return;
  }

  // 2. Se estiver no Modo Seguro (padrão): abre modal com ações deliberadas
  if (spoolSafeTapMode) {
    spoolOpenQuickActionModal(spoolId);
    return;
  }

  // 3. Se estiver no Modo Toque Rápido:
  spoolToggleStatus(spoolId);
}

// Alternância deliberada com proteção contra toques acidentais
function spoolToggleStatus(spoolId) {
  const item = spoolDb.find(s => s.id === spoolId);
  if (!item) return;

  if (item.status === 'rejected') {
    if (confirm(`O Spool ${item.number} está marcado como REPROVADO (${item.rejectedReason || 'Quarentena'}).\nDeseja reverter para Pendente?`)) {
      spoolSetItemStatus(spoolId, 'not-started');
    }
    return;
  }

  if (item.status === 'returned') {
    if (confirm(`O Spool ${item.number} está marcado como DEVOLVIDO (${item.returnedReason || 'sem observação'}).\nDeseja reverter para Pendente?`)) {
      spoolSetItemStatus(spoolId, 'not-started');
    }
    return;
  }

  if (item.status === 'not-started') {
    spoolSetItemStatus(spoolId, 'received');
  } else if (item.status === 'received') {
    spoolSetItemStatus(spoolId, 'installed');
  } else {
    // Confirmação para evitar desmarcar acidentalmente ao rolar a tela no tablet
    const partTxt = item.part ? ` (${item.part})` : '';
    if (confirm(`⚠️ O Spool ${item.number}${partTxt} já está marcado como INSTALADO.\nDeseja realmente desmarcá-lo e voltar para Pendente?`)) {
      spoolSetItemStatus(spoolId, 'not-started');
    }
  }
}

// Modal Rápido de Ação Deliberada (Proteção Total no Tablet)
function spoolOpenQuickActionModal(spoolId) {
  const spool = spoolDb.find(s => s.id === spoolId);
  if (!spool) return;

  const isInst = spool.status === 'installed';
  const isRec = spool.status === 'received';
  const isReturned = spool.status === 'returned';
  const isRej = spool.status === 'rejected';
  const sector = spoolGetSectorMeta(spool.area, [spool]);

  modal(`
    <div style="background:#ffffff; color:#0f172a; padding:18px;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:14px; border-bottom:1px solid #e2e8f0; padding-bottom:12px;">
        <div>
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-size:26px; font-weight:900; font-family:monospace; color:#0f172a;">
              ${esc(spool.number)}
            </span>
            ${spool.part ? `<span class="spool-part-badge" style="font-size:13px; padding:3px 8px;">${esc(spool.part)}</span>` : ''}
            ${spool.subArea ? `<span class="spool-subarea-badge">${esc(spool.subArea)}</span>` : ''}
          </div>
          <small style="color:#64748b; font-weight:700; font-size:12px;">
            ${esc(normalizeDh(spool.dh))} · ${esc(sector.name)} · Ø ${esc(spool.diameter || '—')} · 📏 ${formatSpoolMeters(spoolLengthMeters(spool))}
          </small>
        </div>
        <button type="button" class="icon-button" onclick="closeModal()" title="Fechar" style="color:#64748b;">
          ${icon('close')}
        </button>
      </div>

      <!-- STATUS ATUAL -->
      <div style="margin-bottom:16px;">
        <label style="font-size:11px; font-weight:800; color:#64748b; text-transform:uppercase; display:block; margin-bottom:8px;">
          ALTERAR STATUS DO SPOOL:
        </label>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <button type="button" class="button compact ${isInst ? 'button-green' : 'button-outline'}" style="font-weight:800; height:42px; justify-content:center;" onclick="spoolSetItemStatus('${spool.id}', 'installed'); closeModal();">
            🟢 ${isInst ? '✓ Instalado' : 'Marcar Instalado'}
          </button>
          <button type="button" class="button compact" style="background:${isRec ? '#d97706' : '#fef3c7'}; color:${isRec ? '#ffffff' : '#92400e'}; border:1.5px solid #f59e0b; font-weight:800; height:42px; justify-content:center;" onclick="spoolSetItemStatus('${spool.id}', 'received'); closeModal();">
            🟡 ${isRec ? '✓ Recebido' : 'Marcar Recebido'}
          </button>
          <button type="button" class="button compact" style="background:${isRej ? '#dc2626' : '#fef2f2'}; color:${isRej ? '#ffffff' : '#991b1b'}; border:1.5px solid #ef4444; font-weight:800; height:42px; justify-content:center;" onclick="closeModal(); spoolPromptRejectItem('${spool.id}');">
            🔴 ${isRej ? '✓ Reprovado' : 'Reprovar / Quarentena'}
          </button>
          <button type="button" class="button compact" style="background:${isReturned ? '#ea580c' : '#fff7ed'}; color:${isReturned ? '#ffffff' : '#9a3412'}; border:1.5px solid #f97316; font-weight:800; height:42px; justify-content:center;" onclick="closeModal(); spoolPromptReturnItem('${spool.id}');">
            ↩️ ${isReturned ? '✓ Devolvido' : 'Registrar Devolução'}
          </button>
          <button type="button" class="button button-outline compact" style="color:#64748b; border-color:#cbd5e1; font-weight:800; height:42px; justify-content:center;" onclick="spoolSetItemStatus('${spool.id}', 'not-started'); closeModal();">
            ⚪ ${spool.status === 'not-started' ? '✓ Pendente' : 'Desmarcar (Pendente)'}
          </button>
        </div>
      </div>

      <!-- OBSERVAÇÃO RÁPIDA -->
      <div style="margin-bottom:16px; background:#f8fafc; padding:12px; border-radius:8px; border:1px solid #e2e8f0;">
        <label style="font-size:12px; font-weight:800; color:#0f172a; display:block; margin-bottom:6px;">
          📝 Observação / Notas do Spool:
        </label>
        <div style="display:flex; gap:8px;">
          <input type="text" id="spoolQuickNoteInput" value="${esc(spool.notes || '')}" placeholder="Adicionar observação..." style="flex:1; padding:8px 10px; border-radius:6px; border:1px solid #cbd5e1; font-weight:600; font-size:13px;">
          <button type="button" class="button button-green compact" onclick="spoolSaveQuickNote('${spool.id}')" style="font-weight:800;">
            Salvar
          </button>
        </div>
      </div>

      <!-- RODAPÉ COM DETALHES -->
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; border-top:1px solid #e2e8f0; padding-top:12px;">
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="button button-dark compact" onclick="closeModal(); window.Planta3D && window.Planta3D.openAndFocus('spool', '${spool.id}');" style="font-weight:700; font-size:12px;">
            🧊 ${window.Planta3D && window.Planta3D.hasLink('spool', spool.id) ? 'Localizar no 3D' : 'Vincular no 3D'}
          </button>
          <button type="button" class="button button-outline compact" onclick="closeModal(); spoolOpenTrackingModal('${spool.id}');" style="font-weight:700; color:#0f172a; font-size:12px;">
            📅 Editar Datas & Sequência
          </button>
        </div>
        <button type="button" class="button compact" style="background:#dc2626; color:#ffffff; font-weight:700; font-size:12px; border:none;" onclick="closeModal(); spoolDeleteItem('${spool.id}');">
          🗑️ Excluir
        </button>
      </div>
    </div>
  `, 'modal-medium');
}

function spoolSaveQuickNote(spoolId) {
  const item = spoolDb.find(s => s.id === spoolId);
  if (!item) return;
  const val = (document.getElementById('spoolQuickNoteInput')?.value || '').trim();
  item.notes = val;
  spoolSaveAll(spoolDb);
  toast('Observação salva com sucesso!');
  closeModal();
  renderSpools();
}

function spoolSetSelectedDate(dateStr, autoActivate = false) {
  if (!dateStr) {
    spoolClearDateFilter();
    return;
  }
  spoolSelectedDate = dateStr;
  if (autoActivate && spoolDateFilterMode === 'all') {
    spoolDateFilterMode = 'activity';
  }
  spoolKeepOnlyVisibleSelection();
  renderSpools();
}

// Modal Rápido de Reprovação (Com Motivos Prontos, Ex: Duplicidade da Fábrica)
function spoolPromptRejectItem(spoolId) {
  const item = spoolDb.find(s => s.id === spoolId);
  if (!item) return;

  const currentReason = item.rejectedReason || '';
  const today = getLocalDateStr();
  const userName = (window.currentUser?.name) || 'Pedro Alves';

  modal(`
    <form onsubmit="spoolConfirmRejectItem(event, '${item.id}')">
      ${modalHead('Reprovar Spool / Tubulação', `Spool ${esc(item.number)} · ${esc(item.dh || 'DH 04')} · ${esc(spoolSectorDisplayName(item))}`)}
      <div class="modal-body" style="display:grid; gap:14px; background:#ffffff; color:#0f172a;">
        <div style="background:#fef2f2; border:1.5px solid #f87171; border-radius:10px; padding:12px 14px; display:flex; align-items:flex-start; gap:10px;">
          <span style="font-size:24px; line-height:1;">⛔</span>
          <div>
            <strong style="color:#991b1b; font-size:13px; display:block;">Bloqueio de Tubulação para Montagem</strong>
            <small style="color:#b91c1c; font-size:11.5px; font-weight:600;">Ao reprovar, o spool é sinalizado em vermelho como não liberado/quarentena. Informe abaixo o motivo real encontrado na inspeção.</small>
          </div>
        </div>

        <div>
          <label style="font-size:12px; font-weight:800; color:#0f172a; display:block; margin-bottom:6px;">
            SELECIONE O MOTIVO RÁPIDO:
          </label>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            <button type="button" class="button button-outline compact" onclick="document.getElementById('spoolRejectReasonInput').value = 'Duplicidade enviada pela fábrica'; document.getElementById('spoolRejectReasonInput').focus();" style="border-color:#fca5a5; color:#991b1b; font-weight:700; font-size:11.5px;">
              🏭 Duplicidade da fábrica
            </button>
            <button type="button" class="button button-outline compact" onclick="document.getElementById('spoolRejectReasonInput').value = 'Defeito de solda / visual'; document.getElementById('spoolRejectReasonInput').focus();" style="border-color:#fca5a5; color:#991b1b; font-weight:700; font-size:11.5px;">
              🔍 Defeito de solda
            </button>
            <button type="button" class="button button-outline compact" onclick="document.getElementById('spoolRejectReasonInput').value = 'Dimensional / comprimento incorreto'; document.getElementById('spoolRejectReasonInput').focus();" style="border-color:#fca5a5; color:#991b1b; font-weight:700; font-size:11.5px;">
              📐 Dimensional incorreto
            </button>
            <button type="button" class="button button-outline compact" onclick="document.getElementById('spoolRejectReasonInput').value = 'Avaria / amassado no transporte'; document.getElementById('spoolRejectReasonInput').focus();" style="border-color:#fca5a5; color:#991b1b; font-weight:700; font-size:11.5px;">
              🚚 Avaria no transporte
            </button>
            <button type="button" class="button button-outline compact" onclick="document.getElementById('spoolRejectReasonInput').value = 'Furação / flange incompatível'; document.getElementById('spoolRejectReasonInput').focus();" style="border-color:#fca5a5; color:#991b1b; font-weight:700; font-size:11.5px;">
              ⭕ Flange incompatível
            </button>
          </div>
        </div>

        <div>
          <label style="font-size:12px; font-weight:800; color:#0f172a; display:block; margin-bottom:4px;">
            MOTIVO DA REPROVAÇÃO / RNC *
          </label>
          <input type="text" id="spoolRejectReasonInput" name="reason" required placeholder="Digite o motivo: tamanho errado, furação, solda, dimensional..." value="${esc(currentReason)}" style="width:100%; padding:10px 12px; border-radius:8px; border:1.5px solid #cbd5e1; font-weight:700; font-size:13px; color:#0f172a;">
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div>
            <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Data:</label>
            <input type="date" name="date" value="${item.rejectedDate || today}" style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #cbd5e1; font-weight:700;">
          </div>
          <div>
            <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Responsável pela Reprovação:</label>
            <input type="text" name="responsible" value="${esc(item.rejectedBy || userName)}" style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #cbd5e1; font-weight:700;">
          </div>
        </div>
      </div>
      <div class="modal-foot" style="background:#ffffff; border-top:1px solid #e2e8f0; display:flex; justify-content:space-between;">
        <button type="button" class="button button-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" class="button compact" style="background:#dc2626; color:#ffffff; font-weight:800; border:none; padding:8px 18px;">
          🔴 Confirmar Reprovação
        </button>
      </div>
    </form>
  `, 'modal-medium');
}

function spoolConfirmRejectItem(event, spoolId) {
  event.preventDefault();
  const form = event.target;
  const reason = form.elements.reason?.value.trim() || 'Reprovado na inspeção';
  const date = form.elements.date?.value || getLocalDateStr();
  const resp = form.elements.responsible?.value.trim() || (window.currentUser?.name || 'Pedro Alves');
  const now = new Date().toISOString();

  const item = spoolDb.find(s => s.id === spoolId);
  if (!item) return;

  item.status = 'rejected';
  item.rejectedDate = date;
  item.rejectedAt = now;
  item.rejectedBy = resp;
  item.rejectedReason = reason;
  item.returnedDate = '';
  item.returnedAt = '';
  item.returnedBy = '';
  item.returnedReason = '';

  spoolLogDailyAction(item.number, item.area, 'rejected', date);
  spoolSaveAll(spoolDb);
  closeModal();
  renderSpools();
  toast(`🔴 Spool ${item.number} marcado como REPROVADO (${reason})!`);
}

function spoolPromptReturnItem(spoolId) {
  const item = spoolDb.find(s => s.id === spoolId);
  if (!item) return;
  modal(`
    <form onsubmit="spoolConfirmReturnItem(event, '${item.id}')">
      ${modalHead('Registrar Devolução de Tubo', `Spool ${esc(item.number)} · ${esc(item.dh || 'DH 04')} · ${esc(spoolSectorDisplayName(item))}`)}
      <div class="modal-body" style="display:grid; gap:14px; background:#ffffff; color:#0f172a;">
        <div style="background:#fff7ed; border:1.5px solid #fb923c; border-radius:10px; padding:12px 14px;">
          <strong style="color:#9a3412; font-size:13px; display:block;">↩️ Tubulação devolvida</strong>
          <small style="color:#c2410c; font-size:11.5px; font-weight:600;">Use este status quando o tubo saiu da obra para devolução. A observação é livre e não recebe motivo automático.</small>
        </div>
        <label style="display:grid; gap:5px;"><span style="font-size:12px; font-weight:800;">MOTIVO / OBSERVAÇÃO DA DEVOLUÇÃO *</span><textarea name="reason" required rows="3" placeholder="Ex.: devolvido para correção de comprimento, refazer furação..." style="padding:10px 12px; border-radius:8px; border:1.5px solid #fdba74; font-weight:700; resize:vertical;">${esc(item.returnedReason || '')}</textarea></label>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <label style="display:grid; gap:5px;"><span style="font-size:11px; font-weight:700;">Data da devolução</span><input type="date" name="date" value="${item.returnedDate || getLocalDateStr()}" style="padding:8px 10px; border-radius:6px; border:1px solid #cbd5e1; font-weight:700;"></label>
          <label style="display:grid; gap:5px;"><span style="font-size:11px; font-weight:700;">Responsável</span><input name="responsible" value="${esc(item.returnedBy || window.currentUser?.name || '')}" style="padding:8px 10px; border-radius:6px; border:1px solid #cbd5e1; font-weight:700;"></label>
        </div>
      </div>
      <div class="modal-foot"><button type="button" class="button button-outline" onclick="closeModal()">Cancelar</button><button type="submit" class="button" style="background:#ea580c;color:#fff;font-weight:800;">↩️ Confirmar Devolução</button></div>
    </form>
  `, 'modal-medium');
}

function spoolConfirmReturnItem(event, spoolId) {
  event.preventDefault();
  const item = spoolDb.find(s => s.id === spoolId);
  if (!item) return;
  const form = event.target;
  const date = form.elements.date.value || getLocalDateStr();
  item.status = 'returned';
  item.returnedDate = date;
  item.returnedAt = buildIsoFromLocalDateAndTime(date, getLocalTimeStr());
  item.returnedBy = form.elements.responsible.value.trim() || (window.currentUser?.name || 'Operador');
  item.returnedReason = form.elements.reason.value.trim();
  item.installedDate = '';
  item.installedAt = '';
  item.installedBy = '';
  spoolLogDailyAction(item.number, item.area, 'returned', date);
  spoolSaveAll(spoolDb);
  closeModal();
  renderSpools();
  toast(`↩️ Spool ${item.number} marcado como DEVOLVIDO.`);
}

// Atualizar status diretamente
function spoolSetItemStatus(spoolId, newStatus) {
  const item = spoolDb.find(s => s.id === spoolId);
  if (!item) return;

  const prevStatus = item.status || 'not-started';
  const today = getLocalDateStr();
  const now = new Date().toISOString();

  item.status = newStatus;
  item.updatedAt = now;
  item.statusResetAt = newStatus === 'not-started' ? now : '';
  const user = (window.currentUser?.name) || 'Pedro Alves';
  if (newStatus !== 'returned') {
    item.returnedDate = '';
    item.returnedAt = '';
    item.returnedBy = '';
    item.returnedReason = '';
  }
  if (newStatus === 'installed') {
    let consumedDonor = null;
    if (prevStatus === 'not-started') {
      consumedDonor = spoolConsumePoolReceivedOnInstall(item, now);
    }
    if (consumedDonor) {
      item.receivedDate = consumedDonor.receivedDate || today;
      item.receivedAt = consumedDonor.receivedAt || now;
      item.receivedBy = consumedDonor.receivedBy || user;
      if (consumedDonor.receivedLocation && !item.receivedLocation) {
        item.receivedLocation = consumedDonor.receivedLocation;
      }
      item.receivedPool = false;
    } else if (!item.receivedDate || item.receivedDate === today) {
      // Se não tinha data de recebimento, ou se foi recebido hoje, garante horário idêntico
      item.receivedDate = today;
      item.receivedAt = now;
      item.receivedBy = item.receivedBy || user;
      item.receivedPool = false;
    } else {
      item.receivedPool = false;
    }
    item.installedDate = today;
    item.installedAt = now;
    item.installedBy = user;
    item.rejectedDate = '';
    item.rejectedAt = '';
    item.rejectedBy = '';
    item.rejectedReason = '';
    toast(consumedDonor
      ? `🟢 Spool ${item.number} INSTALADO às ${formatSpoolTime(now)} (baixa automática de 1 un. do estoque recebido)!`
      : `🟢 Spool ${item.number} marcado como INSTALADO às ${formatSpoolTime(now)}!`);
  } else if (newStatus === 'received') {
    item.receivedDate = today;
    item.receivedAt = now;
    item.receivedBy = user;
    item.installedDate = '';
    item.installedAt = '';
    item.installedBy = '';
    item.rejectedDate = '';
    item.rejectedAt = '';
    item.rejectedBy = '';
    item.rejectedReason = '';
    toast(`🟡 Spool ${item.number} marcado como RECEBIDO às ${formatSpoolTime(now)}!`);
  } else if (newStatus === 'rejected') {
    item.rejectedDate = item.rejectedDate || today;
    item.rejectedAt = item.rejectedAt || now;
    item.rejectedBy = item.rejectedBy || user;
    item.rejectedReason = item.rejectedReason || 'Reprovado / Quarentena';
    item.installedDate = '';
    item.installedAt = '';
    item.installedBy = '';
    toast(`🔴 Spool ${item.number} marcado como REPROVADO!`);
  } else {
    item.installedDate = '';
    item.installedAt = '';
    item.installedBy = '';
    item.receivedDate = '';
    item.receivedAt = '';
    item.receivedBy = '';
    item.receivedLocation = '';
    item.receivedPool = false;
    item.rejectedDate = '';
    item.rejectedAt = '';
    item.rejectedBy = '';
    item.rejectedReason = '';
    toast(`⚪ Spool ${item.number} voltou para Pendente.`);
  }

  spoolLogDailyAction(item.number, item.area, newStatus, today);
  spoolSaveAll(spoolDb);
  renderSpools();
}

function spoolLogDailyAction(number, area, status, date) {
  try {
    const logs = JSON.parse(localStorage.getItem(SPOOL_LOG_KEY) || '[]');
    logs.push({
      number,
      area,
      status,
      date,
      time: new Date().toLocaleTimeString('pt-BR'),
      at: new Date().toISOString()
    });
    localStorage.setItem(SPOOL_LOG_KEY, JSON.stringify(logs.slice(-500)));
  } catch (e) { }
}

/* ==========================================================================
   MODAL DE OPÇÕES DE EXPORTAÇÃO (CENTRAL DE DOWNLOAD)
   - Transparência total entre Baixar Tudo vs Baixar Filtrados
   ========================================================================== */

function spoolOpenExportModal() {
  const totalCount = spoolDb.length;
  const filteredList = spoolFilterList(spoolDb);
  const filteredCount = filteredList.length;
  const totalLength = spoolSumLength(spoolDb);
  const filteredLength = spoolSumLength(filteredList);

  const hasActiveFilters = (
    spoolHasStatusFilter() ||
    spoolHasMultiFilters() ||
    spoolDateFilterMode !== 'all' ||
    spoolTypeFilter !== 'all' ||
    spoolDiameterFilter !== 'all' ||
    spoolListFilter !== 'all' ||
    Boolean(spoolSearchTerm) ||
    spoolActiveSector !== 'all' ||
    spoolActiveDh !== 'ALL'
  );

  const targetDate = spoolSelectedDate || getLocalDateStr();
  const formattedDate = new Date(targetDate + 'T12:00:00').toLocaleDateString('pt-BR');
  const installedTodayCount = spoolDb.filter(s => s.status === 'installed' && (s.installedDate === targetDate || (s.installedAt && formatSpoolLocalDate(s.installedAt) === targetDate))).length;
  const installedTodayLength = spoolSumLength(spoolDb.filter(s => s.status === 'installed' && (s.installedDate === targetDate || (s.installedAt && formatSpoolLocalDate(s.installedAt) === targetDate))));

  const activeSectorName = spoolGetSectorMeta(spoolActiveSector, spoolDb).name;

  modal(`
    <div style="padding:18px;">
      ${modalHead('Exportar Spools (PDF & Excel .xlsx)', 'Baixe relatórios executivos em PDF com logos oficiais ou planilhas Excel')}
      
      <div class="modal-body" style="display:flex; flex-direction:column; gap:14px; margin-top:14px;">
        
        <!-- Status dos Filtros Atuais -->
        <div style="background:${hasActiveFilters ? '#f0f9ff' : '#f8fafc'}; border:1.5px solid ${hasActiveFilters ? '#0284c7' : '#cbd5e1'}; border-radius:10px; padding:12px 16px;">
          <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
            <div style="font-size:13px; color:#0f172a; font-weight:700; display:flex; align-items:center; gap:6px;">
              <span>${hasActiveFilters ? '🔍' : '🌐'}</span>
              <span>${hasActiveFilters ? 'Filtros ativos na visualização da tela:' : 'Visualização sem filtros:'}</span>
            </div>
            ${hasActiveFilters ? `
              <button type="button" class="button button-outline compact" onclick="closeModal(); spoolClearAllFilters();" style="font-size:11px; height:26px; padding:2px 8px; color:#ef4444; border-color:#fca5a5;">
                ✕ Limpar Filtros da Tela
              </button>
            ` : ''}
          </div>
          <div style="font-size:12px; color:#475569; margin-top:6px; line-height:1.5;">
            ${hasActiveFilters ? `
              • <strong>Data Hall:</strong> ${spoolActiveDh} · 
              <strong>Setor:</strong> ${activeSectorName}
              ${spoolMultiFilterSummaryParts().map(([label, value]) => ` ? <strong>${label}:</strong> ${esc(value)}`).join('')}
              ${spoolDateFilterMode !== 'all' ? ` · <strong>Data:</strong> ${spoolDateFilterMode === 'installed' ? 'Instalados no Dia' : (spoolDateFilterMode === 'received' ? 'Recebidos no Dia' : 'Atividade no Dia')} (${formattedDate})` : ''}
              ${spoolHasStatusFilter() ? ` · <strong>Status:</strong> ${spoolStatusFilter.map(status => SPOOL_STATUS_OPTIONS.find(option => option.value === status)?.label || status).join(', ')}` : ''}
              ${spoolTypeFilter !== 'all' ? ` · <strong>Tipo:</strong> ${spoolTypeFilter}` : ''}
              ${spoolSearchTerm ? ` · <strong>Busca:</strong> "${esc(spoolSearchTerm)}"` : ''}
              <br><span style="color:#0284c7; font-weight:800;">👉 Exibindo ${filteredCount} de ${totalCount} spools · ${formatSpoolMeters(filteredLength, '0 m')} no filtro.</span>
            ` : `
              • Todos os <strong>${totalCount} spools</strong> da obra estão sendo exibidos · <strong>${formatSpoolMeters(totalLength, '0 m')}</strong> cadastrados.
            `}
          </div>
        </div>

        <!-- NOVO DESTAQUE: Relatório Executivo em PDF com Logos Oficiais Heating Cooling & Afonso França -->
        <div style="border:2px solid #0284c7; background:linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%); border-radius:10px; padding:16px; display:flex; justify-content:space-between; align-items:center; gap:14px; flex-wrap:wrap; box-shadow:0 2px 10px rgba(2,132,199,0.12);">
          <div style="flex:1; min-width:240px;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-size:24px;">📄</span>
              <div>
                <strong style="color:#0369a1; font-size:15px; display:block;">Relatório Executivo em PDF (Logos Oficiais)</strong>
                <span style="font-size:10px; font-weight:800; color:#0369a1; text-transform:uppercase; background:#bae6fd; padding:2px 6px; border-radius:4px; display:inline-block; margin-top:2px;">Heating Cooling & Afonso França Engenharia</span>
              </div>
            </div>
            <p style="margin:6px 0 0 32px; font-size:12px; color:#1e293b; line-height:1.45;">
              Gera documento timbrado oficial com as logos das duas empresas, indicadores de avanço físico diário/acumulado, tabela completa de spools e campos para assinatura e aceite técnico.
            </p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="button button-dark" onclick="closeModal(); spoolOpenReportPDF('daily');" style="font-weight:800; padding:10px 16px; white-space:nowrap; box-shadow:0 2px 6px rgba(0,0,0,0.15);">
              📄 PDF Fechamento do Dia
            </button>
            <button type="button" class="button button-outline" onclick="closeModal(); spoolOpenReportPDF('filtered');" style="font-weight:800; padding:10px 16px; white-space:nowrap; border-color:#0284c7; color:#0369a1; background:#ffffff;">
              📄 PDF Itens da Tela (${filteredCount})
            </button>
          </div>
        </div>

        <!-- OPÇÃO 1: Obra Completa (Todos os DHs) -->
        <div style="border:2px solid #10b981; background:#f0fdf4; border-radius:10px; padding:14px; display:flex; justify-content:space-between; align-items:center; gap:14px; flex-wrap:wrap;">
          <div style="flex:1; min-width:240px;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-size:20px;">🌐</span>
              <div>
                <strong style="color:#065f46; font-size:14px; display:block;">1. Baixar Obra Completa (Sem Filtros)</strong>
                <span style="font-size:10px; font-weight:800; color:#047857; text-transform:uppercase; background:#d1fae5; padding:2px 6px; border-radius:4px; display:inline-block; margin-top:2px;">Recomendado p/ Backup & Edição Geral</span>
              </div>
            </div>
            <p style="margin:6px 0 0 28px; font-size:12px; color:#065f46; line-height:1.4;">
              Baixa <strong>todos os ${totalCount} spools · ${formatSpoolMeters(totalLength, '0 m')}</strong> de toda a obra, independente dos filtros da tela.
            </p>
          </div>
          <button type="button" class="button button-green" onclick="closeModal(); spoolExportUpdatedSpreadsheet('all');" style="font-weight:800; padding:10px 18px; white-space:nowrap;">
            ${icon('download')} Baixar Completa (${totalCount})
          </button>
        </div>

        <!-- OPÇÃO 2: Apenas a Seleção Filtrada -->
        <div style="border:1.5px solid ${hasActiveFilters ? '#3b82f6' : '#cbd5e1'}; background:#ffffff; border-radius:10px; padding:14px; display:flex; justify-content:space-between; align-items:center; gap:14px; flex-wrap:wrap;">
          <div style="flex:1; min-width:240px;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-size:20px;">🔍</span>
              <div>
                <strong style="color:#1e3a8a; font-size:14px; display:block;">2. Baixar Apenas os Itens Filtrados</strong>
                <small style="color:#64748b;">Gera planilha contendo exatamente os spools visíveis na tela</small>
              </div>
            </div>
            <p style="margin:6px 0 0 28px; font-size:12px; color:#475569; line-height:1.4;">
              Exporta somente os <strong>${filteredCount} spools · ${formatSpoolMeters(filteredLength, '0 m')}</strong> que atendem ao filtro atual (${spoolActiveDh} · ${activeSectorName}).
            </p>
          </div>
          <button type="button" class="button button-outline" onclick="closeModal(); spoolExportUpdatedSpreadsheet('filtered');" style="font-weight:800; padding:10px 18px; white-space:nowrap; border-color:#3b82f6; color:#1e40af;" ${filteredCount === 0 ? 'disabled' : ''}>
            ${icon('download')} Baixar Filtrados (${filteredCount})
          </button>
        </div>

        <!-- OPÇÃO 3: Fechamento do Dia -->
        <div style="border:1.5px solid #cbd5e1; background:#ffffff; border-radius:10px; padding:14px; display:flex; justify-content:space-between; align-items:center; gap:14px; flex-wrap:wrap;">
          <div style="flex:1; min-width:240px;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-size:20px;">🟢</span>
              <div>
                <strong style="color:#0f172a; font-size:14px; display:block;">3. Baixar Fechamento Diário (${formattedDate})</strong>
                <small style="color:#64748b;">Relatório com o que foi montado na data selecionada</small>
              </div>
            </div>
            <p style="margin:6px 0 0 28px; font-size:12px; color:#475569; line-height:1.4;">
              Exporta os <strong>${installedTodayCount} spools instalados · ${formatSpoolMeters(installedTodayLength, '0 m')}</strong> no dia para medição de equipe e comprovação.
            </p>
          </div>
          <button type="button" class="button button-outline" onclick="closeModal(); spoolExportUpdatedSpreadsheet('daily');" style="font-weight:700; padding:10px 18px; white-space:nowrap;" ${installedTodayCount === 0 ? 'disabled' : ''}>
            ${icon('download')} Baixar do Dia (${installedTodayCount})
          </button>
        </div>

        <!-- OPÇÃO 4: SUPERCORE DH 04 (34 Spools Cadastrados com Lista Suspensa) -->
        <div style="border:1.5px solid #0284c7; background:#f0f9ff; border-radius:10px; padding:14px; display:flex; justify-content:space-between; align-items:center; gap:14px; flex-wrap:wrap;">
          <div style="flex:1; min-width:240px;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-size:20px;">⚡</span>
              <div>
                <strong style="color:#0369a1; font-size:14px; display:block;">4. Baixar SUPERCORE DH 04 (34 Spools do Esquema)</strong>
                <small style="color:#64748b;">Planilha com os 34 tags cadastrados (26 Instalados, 8 Pendentes) + Circuitos</small>
              </div>
            </div>
            <p style="margin:6px 0 0 28px; font-size:12px; color:#475569; line-height:1.4;">
              Contém os circuitos C1A1-C1A9, C1R1-C1R9, C2A1-C2A8, C2R1-C2R8 com listas suspensas ativas nas células.
            </p>
          </div>
          <button type="button" class="button button-outline" onclick="closeModal(); spoolDownloadSupercoreSpreadsheet();" style="font-weight:800; padding:10px 18px; white-space:nowrap; border-color:#0284c7; color:#0369a1;">
            ${icon('download')} Baixar SUPERCORE DH 04
          </button>
        </div>

        <!-- OPÇÃO 5: Modelo em Branco com Lista Suspensa -->
        <div style="border:1.5px solid #cbd5e1; background:#ffffff; border-radius:10px; padding:14px; display:flex; justify-content:space-between; align-items:center; gap:14px; flex-wrap:wrap;">
          <div style="flex:1; min-width:240px;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-size:20px;">📄</span>
              <div>
                <strong style="color:#0f172a; font-size:14px; display:block;">5. Baixar Modelo em Branco (Com Listas Suspensas)</strong>
                <small style="color:#64748b;">Planilha padrão com dropdowns dos setores presentes nos dados atuais</small>
              </div>
            </div>
            <p style="margin:6px 0 0 28px; font-size:12px; color:#475569; line-height:1.4;">
              Contém as colunas oficiais e validação de dados em cada linha (Data Hall, Setor, Tipo e Status).
            </p>
          </div>
          <button type="button" class="button button-outline" onclick="closeModal(); spoolDownloadSampleSpreadsheet();" style="font-weight:700; padding:10px 18px; white-space:nowrap;">
            ${icon('file')} Baixar Modelo
          </button>
        </div>

      </div>

      <div class="modal-foot" style="margin-top:16px;">
        <button type="button" class="button button-outline" onclick="closeModal()">Fechar</button>
      </div>
    </div>
  `, 'modal-medium');
}

/* ==========================================================================
   EXPORTAÇÃO: BAIXAR PLANILHA COM LISTAS SUSPENSAS (EXCEL .xlsx)
   - Validação de Dados nativa do Excel para:
     * Setores/Locais: somente os presentes nos dados cadastrados/importados
     * Data Halls: DH 01 a DH 10
     * Classificação: Trecho Reto, Válvula de Ponta, Derivação (Ramal)
     * Status: Pendente, Recebido, Instalado
   ========================================================================== */

const SPOOL_DROPDOWN_DHS = Array.from({ length: 10 }, (_, i) => `DH ${String(i + 1).padStart(2, '0')}`);
const SPOOL_DROPDOWN_TYPES = ['Trecho Reto', 'Válvula de Ponta', 'Derivação (Ramal)'];
const SPOOL_DROPDOWN_STATUS = ['Pendente', 'Recebido', 'Instalado', 'Reprovado', 'Devolvido'];

async function ensureSpoolExcelLibrary() {
  if (window.ExcelJS) return true;
  if (typeof loadExternalScript === 'function') {
    try {
      await loadExternalScript('exceljs.min.js', 'exceljs-local');
      if (window.ExcelJS) return true;
    } catch (e) { }
  }
  if (typeof ensureExcelExportLibrary === 'function') {
    return await ensureExcelExportLibrary();
  }
  return !!window.ExcelJS;
}

function addSpoolHelperListSheet(workbook, items = spoolDb) {
  const listSheet = workbook.addWorksheet('Listas_Auxiliares', { state: 'hidden' });
  const sectorNames = spoolGetAvailableSectors(items).map(sector => sector.name);
  const subAreaNames = spoolGetAvailableSubAreas(items).map(subArea => subArea.name);
  sectorNames.forEach((sec, idx) => { listSheet.getCell(`A${idx + 1}`).value = sec; });
  SPOOL_DROPDOWN_DHS.forEach((dh, idx) => { listSheet.getCell(`B${idx + 1}`).value = dh; });
  SPOOL_DROPDOWN_TYPES.forEach((t, idx) => { listSheet.getCell(`C${idx + 1}`).value = t; });
  SPOOL_DROPDOWN_STATUS.forEach((st, idx) => { listSheet.getCell(`D${idx + 1}`).value = st; });
  subAreaNames.forEach((sub, idx) => { listSheet.getCell(`E${idx + 1}`).value = sub; });
  return listSheet;
}

function applySpoolExcelDataValidations(sheet, maxRow = 2500, sectorCount = 0, subAreaCount = 0) {
  if (!sheet.dataValidations) return;

  // 1. Data Hall (DH) na Coluna C
  sheet.dataValidations.add(`C2:C${maxRow}`, {
    type: 'list',
    allowBlank: true,
    formulae: ['Listas_Auxiliares!$B$1:$B$10'],
    showErrorMessage: true,
    errorTitle: 'Data Hall Inválido',
    error: 'Selecione um Data Hall válido (DH 01 a DH 10) na lista suspensa.'
  });

  // 2. Setores / Locais na Coluna D, limitados aos setores realmente existentes.
  if (sectorCount > 0) {
    sheet.dataValidations.add(`D2:D${maxRow}`, {
      type: 'list',
      allowBlank: true,
      formulae: [`Listas_Auxiliares!$A$1:$A$${sectorCount}`],
      showErrorMessage: true,
      errorTitle: 'Setor / Local Inválido',
      error: 'Selecione um setor existente nos dados da planilha.'
    });
  }

  // 3. Subárea na Coluna E, limitada aos valores presentes nos dados.
  if (subAreaCount > 0) {
    sheet.dataValidations.add(`E2:E${maxRow}`, {
      type: 'list',
      allowBlank: true,
      formulae: [`Listas_Auxiliares!$E$1:$E$${subAreaCount}`],
      showErrorMessage: false
    });
  }

  // 4. Classificação na Coluna F
  sheet.dataValidations.add(`F2:F${maxRow}`, {
    type: 'list',
    allowBlank: true,
    formulae: ['Listas_Auxiliares!$C$1:$C$3'],
    showErrorMessage: true,
    errorTitle: 'Classificação Inválida',
    error: 'Selecione Trecho Reto, Válvula de Ponta ou Derivação (Ramal).'
  });

  // 5. Status na Coluna H
  sheet.dataValidations.add(`H2:H${maxRow}`, {
    type: 'list',
    allowBlank: true,
    formulae: ['Listas_Auxiliares!$D$1:$D$5'],
    showErrorMessage: true,
    errorTitle: 'Status Inválido',
    error: 'Selecione Pendente, Recebido, Instalado, Reprovado ou Devolvido na lista suspensa.'
  });
}

function populateSpoolExcelSheet(sheet, items, validationItems = items) {
  sheet.columns = [
    { header: 'TAG / Spool', key: 'tag', width: 16 },
    { header: 'Parte / Sequência', key: 'parte', width: 18 },
    { header: 'Data Hall (DH)', key: 'dh', width: 16 },
    { header: 'Setor', key: 'setor', width: 24 },
    { header: 'Subárea', key: 'subarea', width: 26 },
    { header: 'Classificação', key: 'tipo', width: 22 },
    { header: 'Diâmetro', key: 'diametro', width: 12 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Data de Recebimento', key: 'recData', width: 18 },
    { header: 'Data de Instalação', key: 'instData', width: 18 },
    { header: 'Data de Reprovação', key: 'rejData', width: 18 },
    { header: 'Data de Devolução', key: 'returnData', width: 18 },
    { header: 'Responsável', key: 'resp', width: 22 },
    { header: 'Observações', key: 'obs', width: 32 },
    { header: 'Comprimento (m)', key: 'lengthMeters', width: 16 }
  ];

  // Estilização do cabeçalho
  const headerRow = sheet.getRow(1);
  headerRow.height = 26;
  headerRow.eachCell(cell => {
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2447' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  // Linhas de dados
  items.forEach(s => {
    const secName = spoolSectorDisplayName(s);
    let typeName = 'Trecho Reto';
    if (s.type === 'valve') typeName = 'Válvula de Ponta';
    else if (s.type === 'branch') typeName = 'Derivação (Ramal)';

    let statusName = 'Pendente';
    if (s.status === 'installed') statusName = 'Instalado';
    else if (s.status === 'received') statusName = 'Recebido';
    else if (s.status === 'rejected') statusName = 'Reprovado';
    else if (s.status === 'returned') statusName = 'Devolvido';

    const obsContent = s.status === 'rejected' && s.rejectedReason
      ? `[REPROVADO: ${s.rejectedReason}] ${s.notes || ''}`
      : (s.status === 'returned' && s.returnedReason ? `[DEVOLVIDO: ${s.returnedReason}] ${s.notes || ''}` : (s.notes || ''));

    const row = sheet.addRow({
      tag: s.number,
      parte: s.part || s.seq || '',
      dh: normalizeDh(s.dh),
      setor: secName,
      subarea: s.subArea || '',
      tipo: typeName,
      diametro: s.diameter || '',
      status: statusName,
      recData: s.receivedDate || '',
      instData: s.installedDate || '',
      rejData: s.rejectedDate || '',
      returnData: s.returnedDate || '',
      resp: s.installedBy || s.rejectedBy || s.returnedBy || '',
      obs: obsContent,
      lengthMeters: spoolLengthMeters(s) ?? ''
    });

    row.height = 20;
    row.alignment = { vertical: 'middle' };
    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(8).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(9).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(10).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(11).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(12).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(15).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(15).numFmt = '0.000';

    if (s.status === 'rejected') {
      row.getCell(8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
      row.getCell(8).font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFB91C1C' } };
    } else if (s.status === 'returned') {
      row.getCell(8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEDD5' } };
      row.getCell(8).font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF9A3412' } };
    }
  });

  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = { from: 'A1', to: `O${Math.max(2, sheet.rowCount)}` };

  const maxValidRow = Math.max(2500, items.length + 500);
  applySpoolExcelDataValidations(
    sheet,
    maxValidRow,
    spoolGetAvailableSectors(validationItems).length,
    spoolGetAvailableSubAreas(validationItems).length
  );
}

function spoolMeasurementSummaryRows(items) {
  const source = Array.isArray(items) ? items : [];
  const statusRows = [
    ['Instalado', source.filter(item => item.status === 'installed')],
    ['Recebido', source.filter(item => item.status === 'received')],
    ['Pendente', source.filter(item => item.status === 'not-started')],
    ['Reprovado', source.filter(item => item.status === 'rejected')],
    ['Devolvido', source.filter(item => item.status === 'returned')]
  ];
  return [
    ['Medição', 'Quantidade de Spools', 'Comprimento (m)', 'Sem metragem'],
    ['Total do recorte', source.length, spoolSumLength(source), source.length - spoolKnownLengthCount(source)],
    ...statusRows.map(([label, list]) => [label, list.length, spoolSumLength(list), list.length - spoolKnownLengthCount(list)]),
    ['Restante a instalar', source.filter(item => item.status !== 'installed').length, spoolSumLength(source.filter(item => item.status !== 'installed')), source.filter(item => item.status !== 'installed').length - spoolKnownLengthCount(source.filter(item => item.status !== 'installed'))]
  ];
}

function addSpoolMeasurementSummarySheet(workbook, items) {
  const sheet = workbook.addWorksheet('Resumo_Metragem');
  sheet.columns = [{ width: 24 }, { width: 22 }, { width: 20 }, { width: 18 }];
  spoolMeasurementSummaryRows(items).forEach((row, rowIndex) => {
    row.forEach((value, columnIndex) => {
      sheet.getCell(rowIndex + 1, columnIndex + 1).value = value;
    });
  });
  sheet.getRow(1).eachCell(cell => {
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2447' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });
  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
    sheet.getCell(rowNumber, 2).numFmt = '0';
    sheet.getCell(rowNumber, 3).numFmt = '0.000';
    sheet.getCell(rowNumber, 4).numFmt = '0';
  }
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  return sheet;
}

async function downloadExcelJsWorkbook(workbook, filename) {
  const buffer = await workbook.xlsx.writeBuffer();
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

async function spoolExportUpdatedSpreadsheet(scope = 'all') {
  await ensureSpoolExcelLibrary();

  let listToExport = spoolDb;
  let exportDhTitle = 'Todos_DHs';

  if (scope === 'filtered') {
    const filtered = spoolFilterList(spoolDb);
    if (!filtered.length) {
      return toast('Nenhum spool corresponde aos filtros selecionados para exportar.', true);
    }
    listToExport = filtered;
    exportDhTitle = 'Filtrados';
    if (spoolActiveDh !== 'ALL') exportDhTitle += `_${spoolActiveDh.replace(/\s+/g, '_')}`;
    if (spoolActiveSector !== 'all') exportDhTitle += `_${spoolActiveSector}`;
  } else if (scope === 'daily') {
    const targetDate = spoolSelectedDate || getLocalDateStr();
    const dailyItems = spoolDb.filter(s => s.status === 'installed' && (s.installedDate === targetDate || (s.installedAt && formatSpoolLocalDate(s.installedAt) === targetDate)));
    if (!dailyItems.length) {
      return toast(`Nenhum spool instalado em ${new Date(targetDate + 'T12:00:00').toLocaleDateString('pt-BR')} para exportar.`, true);
    }
    listToExport = dailyItems;
    exportDhTitle = `Fechamento_${targetDate}`;
  }

  if (!listToExport.length) {
    return toast('Nenhum spool cadastrado para exportar.', true);
  }

  const todayStr = getLocalDateStr();
  let filename = `Planilha_Spools_Completa_${exportDhTitle}_${todayStr}.xlsx`;
  let toastMsg = `📥 Planilha com listas suspensas (${listToExport.length} spools) baixada com sucesso!`;
  if (scope === 'filtered') {
    filename = `Planilha_Spools_Filtrados_${exportDhTitle}_${todayStr}.xlsx`;
    toastMsg = `📥 Planilha filtrada com listas suspensas (${listToExport.length} spools) baixada com sucesso!`;
  } else if (scope === 'daily') {
    filename = `Planilha_Spools_Fechamento_${exportDhTitle}_${todayStr}.xlsx`;
    toastMsg = `📥 Fechamento diário (${listToExport.length} itens) baixado com sucesso!`;
  }

  if (window.ExcelJS) {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Heating Cooling';
    workbook.created = new Date();

    // 1. Cria aba oculta usando apenas os setores presentes nos dados exportados.
    addSpoolHelperListSheet(workbook, listToExport);

    // 2. Aba Principal
    const sheetTitle = scope === 'daily' ? 'Fechamento_Dia' : (scope === 'filtered' ? 'Spools_Filtrados' : 'Todos_os_Spools');
    const mainWs = workbook.addWorksheet(sheetTitle);
    populateSpoolExcelSheet(mainWs, listToExport);
    addSpoolMeasurementSummarySheet(workbook, listToExport);

    // Exporta uma única aba mestre com todos os spools e validações ativas, garantindo edição sem duplicidade
    await downloadExcelJsWorkbook(workbook, filename);
    toast(toastMsg);
    return;
  }

  // Fallback caso ExcelJS não esteja disponível
  if (!window.XLSX) return toast('Biblioteca Excel carregando...', true);

  const header = ['TAG / Spool', 'Parte / Sequência', 'Data Hall (DH)', 'Setor', 'Subárea', 'Classificação', 'Diâmetro', 'Status', 'Data de Recebimento', 'Data de Instalação', 'Data de Reprovação', 'Data de Devolução', 'Responsável', 'Observações', 'Comprimento (m)'];
  const rows = [header];
  listToExport.forEach(s => {
    const secName = spoolSectorDisplayName(s);
    let typeName = 'Trecho Reto';
    if (s.type === 'valve') typeName = 'Válvula de Ponta';
    else if (s.type === 'branch') typeName = 'Derivação (Ramal)';
    let statusName = s.status === 'installed' ? 'Instalado' : (s.status === 'received' ? 'Recebido' : (s.status === 'rejected' ? 'Reprovado' : (s.status === 'returned' ? 'Devolvido' : 'Pendente')));
    const obsVal = s.status === 'rejected' && s.rejectedReason
      ? `[REPROVADO: ${s.rejectedReason}] ${s.notes || ''}`
      : (s.status === 'returned' && s.returnedReason ? `[DEVOLVIDO: ${s.returnedReason}] ${s.notes || ''}` : (s.notes || ''));
    rows.push([s.number, s.part || s.seq || '', normalizeDh(s.dh), secName, s.subArea || '', typeName, s.diameter || '', statusName, s.receivedDate || '', s.installedDate || '', s.rejectedDate || '', s.returnedDate || '', s.installedBy || s.rejectedBy || s.returnedBy || '', obsVal, spoolLengthMeters(s) ?? '']);
  });

  const wb = XLSX.utils.book_new();
  const mainWs = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, mainWs, 'Todos_os_Spools');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(spoolMeasurementSummaryRows(listToExport)), 'Resumo_Metragem');
  XLSX.writeFile(wb, filename);
  toast(toastMsg);
}

/* ==========================================================================
   EXPORTAÇÃO: MODELO PRÉ-FORMATADO COM OS SETORES EXISTENTES
   ========================================================================== */

async function spoolDownloadSupercoreSpreadsheet() {
  await ensureSpoolExcelLibrary();

  if (window.ExcelJS) {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Heating Cooling';
    workbook.created = new Date();

    const items = spoolDb.filter(s => normalizeDh(s.dh) === 'DH 04' && s.area === 'supercore');
    const exportItems = items.length ? items : SUPERCORE_DH04_INITIAL_SPOOLS.map(sc => ({
      number: sc.number,
      dh: 'DH 04',
      area: 'supercore',
      sectorName: 'SUPERCORE',
      type: 'straight',
      diameter: '10"',
      status: sc.status,
      notes: sc.notes
    }));
    addSpoolHelperListSheet(workbook, exportItems);
    const sheet = workbook.addWorksheet('SUPERCORE_DH04');
    populateSpoolExcelSheet(sheet, exportItems);
    addSpoolMeasurementSummarySheet(workbook, exportItems);
    await downloadExcelJsWorkbook(workbook, 'Planilha_Spools_SUPERCORE_DH04.xlsx');
    toast('Planilha SUPERCORE DH 04 com listas suspensas baixada com sucesso!');
    return;
  }

  // Fallback para download do arquivo pré-gerado com listas suspensas
  const link = document.createElement('a');
  link.href = 'Planilha_Spools_SUPERCORE_DH04.xlsx';
  link.download = 'Planilha_Spools_SUPERCORE_DH04.xlsx';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  toast('Planilha SUPERCORE DH 04 baixada!');
}

async function spoolDownloadSampleSpreadsheet() {
  await ensureSpoolExcelLibrary();

  if (window.ExcelJS) {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Heating Cooling';
    workbook.created = new Date();

    addSpoolHelperListSheet(workbook, spoolDb);
    const sheet = workbook.addWorksheet('Modelo_Spools');
    populateSpoolExcelSheet(sheet, [], spoolDb);
    await downloadExcelJsWorkbook(workbook, 'Modelo_Importacao_Spools_Lista_Suspensa.xlsx');
    toast('Planilha modelo com os setores atuais baixada com sucesso!');
    return;
  }

  // Fallback sem lista fixa: gera um modelo vazio em vez de servir setores antigos.
  if (window.XLSX) {
    const header = ['TAG / Spool', 'Parte / Sequência', 'Data Hall (DH)', 'Setor', 'Subárea', 'Classificação', 'Diâmetro', 'Status', 'Data de Recebimento', 'Data de Instalação', 'Data de Reprovação', 'Data de Devolução', 'Responsável', 'Observações', 'Comprimento (m)'];
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([header]);
    XLSX.utils.book_append_sheet(workbook, sheet, 'Modelo_Spools');
    XLSX.writeFile(workbook, 'Modelo_Importacao_Spools.xlsx');
    toast('Planilha modelo vazia baixada com sucesso!');
    return;
  }

  toast('Não foi possível gerar a planilha modelo neste dispositivo.', true);
}

/* ==========================================================================
   MODAL: SUBIR PLANILHA (EXCEL / CSV) COM SUPORTE TOTAL A DH E TODOS OS SETORES
   ========================================================================== */

function spoolOpenImportModal() {
  const currentDh = (spoolActiveDh === 'ALL' ? 'DH 04' : spoolActiveDh);
  const availableSectors = spoolGetAvailableSectors(spoolDb);
  const selectedSector = spoolActiveSector !== 'all' && availableSectors.some(sec => sec.id === spoolActiveSector)
    ? spoolActiveSector
    : '';

  modal(`
    <div>
      ${modalHead('Subir Planilha de Spools (Excel / CSV)', 'Os setores serão lidos diretamente da coluna Setor da planilha')}
      <div class="modal-body" style="display:grid; gap:16px; background:#ffffff; color:#0f172a;">
        
        <!-- Seleção de DH e Setor Padrão para itens sem coluna específica -->
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
          <label>
            <span style="font-weight:800; font-size:12px; color:#0f172a; display:block; margin-bottom:4px;">
              DATA HALL PADRÃO (Para itens sem DH na planilha ou substituição direta)
            </span>
            <select id="spoolImportDefaultDh" style="width:100%; padding:9px 12px; border-radius:8px; border:1.5px solid #cbd5e1; background:#ffffff; color:#0f172a; font-weight:700;">
              ${Array.from({ length: 10 }, (_, i) => {
    const name = `DH ${String(i + 1).padStart(2, '0')}`;
    const isSel = normalizeDh(currentDh) === name;
    return `<option value="${name}" ${isSel ? 'selected' : ''}>${name}</option>`;
  }).join('')}
            </select>
          </label>

          <label>
            <span style="font-weight:800; font-size:12px; color:#0f172a; display:block; margin-bottom:4px;">
              SETOR PADRÃO (Se a planilha não informar setor)
            </span>
            <select id="spoolImportDefaultSector" style="width:100%; padding:9px 12px; border-radius:8px; border:1.5px solid #cbd5e1; background:#ffffff; color:#0f172a; font-weight:700;">
              <option value="" ${selectedSector ? '' : 'selected'}>Não preencher — ler da planilha</option>
              ${availableSectors.map(sec => `
                <option value="${esc(sec.id)}" ${sec.id === selectedSector ? 'selected' : ''}>${sec.icon} ${esc(sec.name)}</option>
              `).join('')}
            </select>
          </label>
        </div>

        <!-- MODO DE IMPORTAÇÃO COM CONTROLE TOTAL E TRANSPARENTE -->
        <div style="background:#f8fafc; border:1.5px solid #cbd5e1; border-radius:10px; padding:14px;">
          <span style="font-weight:900; font-size:12px; color:#0f172a; display:block; margin-bottom:10px; text-transform:uppercase; letter-spacing:0.5px;">
            COMO APLICAR ESTA PLANILHA NO SISTEMA:
          </span>
          
          <label style="display:flex; align-items:flex-start; gap:10px; font-size:13px; font-weight:700; color:#0f172a; cursor:pointer; margin-bottom:10px;">
            <input type="radio" name="spoolImportMode" value="replace_dhs_in_sheet" style="margin-top:2px;">
            <div>
              <strong style="color:#047857;">Substituir apenas os Data Halls que constarem na planilha</strong>
              <small style="display:block; color:#64748b; font-weight:500; margin-top:2px;">
                Exemplo: se a planilha contém spools de DH 04 e DH 06, apaga os spools anteriores desses DHs e cadastra os da planilha. Os demais DHs (DH 01, etc.) permanecem 100% intactos!
              </small>
            </div>
          </label>

          <label style="display:flex; align-items:flex-start; gap:10px; font-size:13px; font-weight:700; color:#0f172a; cursor:pointer; margin-bottom:10px;">
            <input type="radio" name="spoolImportMode" value="replace_selected_dh" style="margin-top:2px;">
            <div>
              <strong style="color:#0369a1;">Substituir APENAS o Data Hall padrão selecionado acima</strong>
              <small style="display:block; color:#64748b; font-weight:500; margin-top:2px;">
                Apaga somente os spools do DH escolhido no menu suspenso acima e cadastra os spools da planilha para ele.
              </small>
            </div>
          </label>

          <label style="display:flex; align-items:flex-start; gap:10px; font-size:13px; font-weight:700; color:#0f172a; cursor:pointer; margin-bottom:10px;">
            <input type="radio" name="spoolImportMode" value="merge" checked style="margin-top:2px;">
            <div>
              <strong style="color:#d97706;">Mesclar / Incrementar</strong> (Recomendado)
              <small style="display:block; color:#64748b; font-weight:500; margin-top:2px;">
                Não apaga nada: apenas atualiza status dos spools existentes e insere novas tags.
              </small>
            </div>
          </label>

          <label style="display:flex; align-items:flex-start; gap:10px; font-size:13px; font-weight:700; color:#b91c1c; cursor:pointer;">
            <input type="radio" name="spoolImportMode" value="replace_all" style="margin-top:2px;">
            <div>
              <strong style="color:#b91c1c;">Substituir TODO o banco da obra</strong>
              <small style="display:block; color:#ef4444; font-weight:500; margin-top:2px;">
                Atenção: apaga TODOS os spools de todos os DHs e mantém estritamente os spools presentes nesta planilha.
              </small>
            </div>
          </label>
        </div>

        <!-- DROP ZONE DE ARQUIVO EXCEL -->
        <div style="background:#f0f9ff; border:2px dashed #0284c7; border-radius:12px; padding:24px 20px; text-align:center; cursor:pointer;" onclick="document.getElementById('spoolExcelFileInput').click()">
          <span style="font-size:38px; display:block; margin-bottom:8px;">📊</span>
          <strong style="color:#0f172a; font-size:16px; display:block; font-weight:800;">Clique ou Arraste sua Planilha Excel (.xlsx, .xls ou .csv)</strong>
          <span style="color:#475569; font-size:13px; margin-top:6px; display:block; font-weight:600;">
            O sistema lê automaticamente as colunas: <strong>TAG / Spool</strong>, <strong>Parte / Sequência</strong>, <strong>Data Hall (DH)</strong>, <strong>Setor</strong>, <strong>Subárea</strong>, <strong>Classificação</strong>, <strong>Diâmetro</strong> e <strong>Status</strong> em todas as abas.
          </span>
          <input type="file" id="spoolExcelFileInput" accept=".xlsx,.xls,.csv" style="display:none;" onchange="spoolHandleExcelUpload(event)">
        </div>

        <!-- DOWNLOADS DE APOIO -->
        <div style="display:flex; justify-content:space-between; align-items:center; background:#f1f5f9; padding:12px 16px; border-radius:8px; border:1.5px solid #cbd5e1; flex-wrap:wrap; gap:10px;">
          <div>
            <strong style="color:#0f172a; font-size:13px; display:block; font-weight:800;">Modelos e Backup:</strong>
            <small style="color:#475569; font-weight:600;">Baixe a planilha completa com todos os dados atuais antes de fazer grandes alterações.</small>
          </div>
          <div style="display:flex; gap:8px;">
            <button type="button" class="button button-outline compact" onclick="spoolDownloadSampleSpreadsheet()" style="color:#0f172a; font-weight:800; border-color:#94a3b8; background:#ffffff;">
              ${icon('download')} Baixar Modelo Excel
            </button>
            <button type="button" class="button button-green compact" onclick="spoolExportUpdatedSpreadsheet('all')" style="font-weight:800;">
              ${icon('download')} Baixar Dados Atuais (${spoolDb.length})
            </button>
          </div>
        </div>

        <div id="spoolImportPreviewArea"></div>
      </div>
      <div class="modal-foot" style="background:#ffffff; border-top:1px solid #e2e8f0;">
        <button type="button" class="button button-outline" onclick="closeModal()">Cancelar</button>
      </div>
    </div>
  `, 'modal-large');
}

async function spoolHandleExcelUpload(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  toast('Lendo planilha Excel...');

  try {
    const defaultDh = normalizeDh(document.getElementById('spoolImportDefaultDh')?.value || 'DH 04');
    const defaultSector = document.getElementById('spoolImportDefaultSector')?.value || '';
    const defaultSectorName = defaultSector ? spoolGetSectorMeta(defaultSector, spoolDb).name : '';

    const data = await file.arrayBuffer();
    const workbook = XLSX.read(data, { type: 'array' });

    if (!workbook.SheetNames || !workbook.SheetNames.length) {
      return toast('Arquivo Excel vazio ou sem abas.', true);
    }

    const parsedSpools = [];
    const seenSpoolKeys = new Map();

    // Se a planilha contiver a aba principal consolidada (ex: "Todos_os_Spools", "Todos os Spools", "Spools_Filtrados"),
    // processa APENAS ela para evitar que abas secundárias desatualizadas sobrescrevam os dados editados pelo usuário
    const masterSheetName = workbook.SheetNames.find(n => /todos.*spool|spools_filtrados|supercore.*dh/i.test(n));
    const sheetsToProcess = masterSheetName ? [masterSheetName] : workbook.SheetNames.filter(n => !/^Listas?_Auxiliar|Auxiliar/i.test(n));

    for (const sheetName of sheetsToProcess) {
      const worksheet = workbook.Sheets[sheetName];
      if (!worksheet) continue;

      // 1. DESFAZER MESCLAGEM DE CÉLULAS (!merges): Preenche células mescladas com o valor do topo
      if (worksheet['!merges']) {
        worksheet['!merges'].forEach(range => {
          const startCellAddress = XLSX.utils.encode_cell(range.s);
          const startCell = worksheet[startCellAddress];
          if (startCell && startCell.v !== undefined) {
            for (let R = range.s.r; R <= range.e.r; ++R) {
              for (let C = range.s.c; C <= range.e.c; ++C) {
                const cellAddress = XLSX.utils.encode_cell({ r: R, c: C });
                if (!worksheet[cellAddress] || worksheet[cellAddress].v === undefined) {
                  worksheet[cellAddress] = { t: startCell.t, v: startCell.v, w: startCell.w };
                }
              }
            }
          }
        });
      }

      const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });
      if (!rows || rows.length < 2) continue;

      // 2. DETECTAR LINHA DE CABEÇALHO
      let headerRowIndex = -1;
      let tagIdx = -1;
      let dhIdx = -1;
      let typeIdx = -1;
      let diaIdx = -1;
      let statusIdx = -1;
      let sectorIdx = -1;
      let recDateIdx = -1;
      let instDateIdx = -1;
      let rejDateIdx = -1;
      let returnDateIdx = -1;
      let respIdx = -1;
      let notesIdx = -1;
      let partIdx = -1;
      let subAreaIdx = -1;
      let lengthIdx = -1;

      for (let r = 0; r < Math.min(rows.length, 20); r++) {
        const rowStr = rows[r].map(c => String(c || '').trim().toLowerCase());
        const tIdx = rowStr.findIndex(h => /^(?:tag|spool|tubo|tag\s*\/|n[uú]mero\s*(?:do\s*)?(?:spool|tubo)?)$/i.test(h) || (/tag|spool/.test(h) && !/status|setor|dh|data/.test(h)));
        const numIdx = rowStr.findIndex(h => /n[uú]mero|c[oó]digo/i.test(h) && !/documento|nf|nota/i.test(h));

        if (tIdx !== -1 || numIdx !== -1) {
          headerRowIndex = r;
          tagIdx = tIdx !== -1 ? tIdx : numIdx;
          dhIdx = rowStr.findIndex(h => /dh|data.*hall|datahall|sala|ambiente|hall/i.test(h));
          typeIdx = rowStr.findIndex(h => /tipo|trecho|classific|reta|deriva|valv/i.test(h));
          diaIdx = rowStr.findIndex(h => /di[aâ]metro|dimens|bitola|polegada/i.test(h));
          statusIdx = rowStr.findIndex(h => /status|situa/i.test(h));
          sectorIdx = rowStr.findIndex(h => /setor|área|area|corredor/i.test(h));
          recDateIdx = rowStr.findIndex(h => /rec.*data|data.*rec/i.test(h));
          instDateIdx = rowStr.findIndex(h => /inst.*data|data.*inst|montad.*em/i.test(h));
          rejDateIdx = rowStr.findIndex(h => /reprov.*data|data.*reprov|rejeit.*data|data.*rejeit/i.test(h));
          returnDateIdx = rowStr.findIndex(h => /devol.*data|data.*devol|retorn.*data|data.*retorn/i.test(h));
          respIdx = rowStr.findIndex(h => /resp|instalador|quem/i.test(h));
          notesIdx = rowStr.findIndex(h => /obs|observa|descri|nota/i.test(h));
          partIdx = rowStr.findIndex(h => /^(?:parte|parte\s*\/\s*sequ[eê]ncia|seq\.?|sequ[eê]ncia|sub.*pe[cç]a|divis[aã]o|conjunto)$/i.test(h));
          if (partIdx === tagIdx) partIdx = -1;
          subAreaIdx = rowStr.findIndex(h => /sub.*[aá]rea|sub.*tipo|sub.*setor|subsistema|sistema/i.test(h));
          lengthIdx = rowStr.findIndex(h => /comprimento|metragem|extens[aã]o|length/i.test(h));
          break;
        }
      }

      if (headerRowIndex === -1) {
        headerRowIndex = 0;
        tagIdx = 0;
      }

      // Se o nome da aba indicar um DH (ex: "DH 06", "DH 6", "DH06"), usa ele como padrão
      let sheetDh = defaultDh;
      const sheetDhMatch = sheetName.match(/\b(?:dh|data\s*hall)?\s*0?(\d+)\b/i);
      if (/dh/i.test(sheetName) && sheetDhMatch) {
        sheetDh = `DH ${String(parseInt(sheetDhMatch[1], 10)).padStart(2, '0')}`;
      }

      let currentDh = sheetDh;
      // Se a coluna Setor existe, somente seus valores (com preenchimento para
      // baixo) são usados. O setor padrão vale apenas para planilhas sem a coluna.
      let currentSector = sectorIdx === -1 ? defaultSector : '';
      let currentSectorName = sectorIdx === -1 ? defaultSectorName : '';

      // 3. PROCESSAR LINHAS
      for (let i = headerRowIndex + 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row || !row.length) continue;

        const rowCells = row.map(c => String(c || '').trim());
        const fullRowText = rowCells.filter(Boolean).join(' ');
        if (!fullRowText) continue;

        // Linha divisória de DH
        const dhLineMatch = fullRowText.match(/\b(?:dh|data\s*hall)\s*0?(\d+)\b/i);
        if (dhLineMatch && (!row[tagIdx] || /^(?:dh|data\s*hall)\s*0?\d+$/i.test(rowCells[tagIdx]))) {
          currentDh = `DH ${String(parseInt(dhLineMatch[1], 10)).padStart(2, '0')}`;
          continue;
        }

        // DH na coluna: se informado, atualiza o preenchimento contínuo (fill-down)
        if (dhIdx !== -1 && row[dhIdx] && String(row[dhIdx]).trim()) {
          currentDh = normalizeDh(row[dhIdx]);
        }
        const targetDh = currentDh;

        // Setor na coluna: se informado, atualiza o preenchimento contínuo
        if (sectorIdx !== -1 && row[sectorIdx] && String(row[sectorIdx]).trim()) {
          currentSectorName = String(row[sectorIdx]).trim();
          currentSector = normalizeSector(currentSectorName);
        }
        const sectorVal = currentSector;
        const sectorNameVal = currentSectorName;

        // Tag:
        const rawTagVal = tagIdx !== -1 && row[tagIdx] !== undefined ? String(row[tagIdx]).trim() : '';
        if (!rawTagVal) continue;
        if (/^(tag|spool|n[uú]mero|item|código)$/i.test(rawTagVal)) continue;

        // Suporte a múltiplas tags no mesmo campo (ex: "2001, 2002, 2003" ou "2001 a 2010")
        const extractedTags = [];
        const rangeMatch = rawTagVal.match(/^(\d+)\s*(?:a|à|até|-)\s*(\d+)$/i);
        if (rangeMatch) {
          const startNum = parseInt(rangeMatch[1], 10);
          const endNum = parseInt(rangeMatch[2], 10);
          if (startNum <= endNum && endNum - startNum <= 300) {
            const padLen = rangeMatch[1].length;
            for (let n = startNum; n <= endNum; n++) {
              extractedTags.push(String(n).padStart(padLen, '0'));
            }
          }
        }

        if (!extractedTags.length) {
          const parts = rawTagVal.split(/[\n,;\t/]+/).map(t => t.trim()).filter(Boolean);
          if (parts.length > 0) {
            extractedTags.push(...parts);
          } else {
            extractedTags.push(rawTagVal);
          }
        }

        // Classificação
        let typeVal = 'straight';
        if (typeIdx !== -1 && row[typeIdx]) {
          const tStr = String(row[typeIdx]).toLowerCase();
          if (/valv|vlv|bloqueio/i.test(tStr)) typeVal = 'valve';
          else if (/deriv|ramal|m[aá]quina|fw|drop/i.test(tStr)) typeVal = 'branch';
          else if (/reta|barramento|mestra|linha/i.test(tStr)) typeVal = 'straight';
        }

        // Diâmetro
        let diaVal = typeVal === 'straight' ? '8"' : (typeVal === 'valve' ? '8"' : '2.1/2"');
        if (diaIdx !== -1 && row[diaIdx]) diaVal = String(row[diaIdx]).trim();

        // Status
        let statusVal = 'not-started';
        if (statusIdx !== -1 && row[statusIdx] !== undefined) {
          const sStr = String(row[statusIdx]).toLowerCase().trim();
          if (/instal|montad|conclu|ok/i.test(sStr)) {
            statusVal = 'installed';
          } else if (/receb|obra|cheg/i.test(sStr)) {
            statusVal = 'received';
          } else if (/devol|retornad.*f[aá]bric/i.test(sStr)) {
            statusVal = 'returned';
          } else if (/reprov|rejeit|quarent|rnc|defeit/i.test(sStr)) {
            statusVal = 'rejected';
          } else if (/pend|aguard|fabr|n[aã]o/i.test(sStr)) {
            statusVal = 'not-started';
          }
        }

        const notesVal = notesIdx !== -1 && row[notesIdx] ? String(row[notesIdx]).trim() : '';
        const partColVal = partIdx !== -1 && row[partIdx] ? String(row[partIdx]).trim() : '';
        const subAreaColVal = subAreaIdx !== -1 && row[subAreaIdx] ? String(row[subAreaIdx]).trim() : '';
        const lengthMetersVal = lengthIdx !== -1 ? spoolParseLengthMeters(row[lengthIdx]) : null;

        extractedTags.forEach(rawTag => {
          let tagVal = rawTag;
          let partVal = partColVal;

          // Se a tag contiver "(1 de 2)" ou "- 1/2", extrai tag e parte
          const tagPartMatch = rawTag.match(/^(.+?)\s*[\(\[\-]\s*(\d+\s*(?:de|\/)\s*\d+|parte\s*\d+|sub\s*\d+)\s*[\)\]]?$/i);
          if (tagPartMatch) {
            tagVal = tagPartMatch[1].trim();
            if (!partVal) partVal = tagPartMatch[2].trim();
          }

          let finalType = typeVal;
          if (typeIdx === -1 || !row[typeIdx]) {
            if (/valv/i.test(tagVal)) finalType = 'valve';
            else {
              const numInt = parseInt(tagVal.replace(/\D/g, ''), 10);
              if (numInt >= 1600 && numInt <= 1710) finalType = 'straight';
              else if (!isNaN(numInt) && numInt > 0) finalType = 'branch';
            }
          }
          if (finalType !== 'valve') {
            const forcedType = spoolResolveForcedTypeBySectorDiameter(sectorVal, diaVal);
            if (forcedType) finalType = forcedType;
          }

          // Conta ocorrências para manter IDs temporários únicos; as partes são fechadas após ler toda a planilha.
          let partSuffix = partVal;
          const baseKey = `${targetDh}|${sectorVal}|${tagVal}`;
          const currentCount = seenSpoolKeys.get(baseKey) || 0;
          seenSpoolKeys.set(baseKey, currentCount + 1);

          let instDate = '';
          let instAt = '';
          let instBy = '';
          if (statusVal === 'installed') {
            // Nunca inventa "hoje" durante a leitura. No merge, uma data
            // ausente preserva o historico existente; somente status novos
            // recebem a data atual na confirmacao da importacao.
            instDate = (instDateIdx !== -1 && row[instDateIdx]) ? String(row[instDateIdx]).trim() : '';
            instAt = instDate ? `${instDate}T10:00:00.000Z` : '';
            instBy = (respIdx !== -1 && row[respIdx]) ? String(row[respIdx]).trim() : (currentUser?.name || 'Pedro Alves');
          }

          let recDate = '';
          let recAt = '';
          if (statusVal === 'received') {
            recDate = (recDateIdx !== -1 && row[recDateIdx]) ? String(row[recDateIdx]).trim() : '';
            recAt = recDate ? `${recDate}T08:00:00.000Z` : '';
          }

          let rejDate = '';
          let rejAt = '';
          let rejBy = '';
          let rejReason = '';
          if (statusVal === 'rejected') {
            rejDate = (rejDateIdx !== -1 && row[rejDateIdx]) ? String(row[rejDateIdx]).trim() : '';
            rejAt = rejDate ? `${rejDate}T10:00:00.000Z` : '';
            rejBy = (respIdx !== -1 && row[respIdx]) ? String(row[respIdx]).trim() : (currentUser?.name || 'Pedro Alves');
            rejReason = notesVal;
          }

          let returnedDate = '';
          let returnedAt = '';
          let returnedBy = '';
          let returnedReason = '';
          if (statusVal === 'returned') {
            returnedDate = (returnDateIdx !== -1 && row[returnDateIdx]) ? String(row[returnDateIdx]).trim() : '';
            returnedAt = returnedDate ? `${returnedDate}T10:00:00.000Z` : '';
            returnedBy = (respIdx !== -1 && row[respIdx]) ? String(row[respIdx]).trim() : (currentUser?.name || 'Pedro Alves');
            returnedReason = notesVal;
          }

          const safePartId = partSuffix ? `-${partSuffix.replace(/[^a-zA-Z0-9]/g, '_')}` : (currentCount > 0 ? `-${currentCount + 1}` : '');
          parsedSpools.push({
            id: `spool-${targetDh.replace(/\s+/g, '')}-${sectorVal}-${tagVal}${safePartId}`,
            number: tagVal,
            part: spoolNormalizePart(partSuffix || ''),
            subArea: subAreaColVal || '',
            dh: targetDh,
            area: sectorVal,
            sectorName: sectorNameVal,
            type: finalType,
            diameter: diaVal,
            lengthMeters: lengthMetersVal,
            status: statusVal,
            installedDate: instDate,
            installedAt: instAt,
            installedBy: instBy,
            receivedDate: recDate,
            receivedAt: recAt,
            rejectedDate: rejDate,
            rejectedAt: rejAt,
            rejectedBy: rejBy,
            rejectedReason: rejReason,
            returnedDate,
            returnedAt,
            returnedBy,
            returnedReason,
            circuit: spoolResolveCircuit({ notes: notesVal }),
            notes: notesVal
          });
        });
      }
    }

    // Tags repetidas sem sequência explícita representam peças físicas separadas.
    // Depois de conhecer o total, nomeia corretamente como "1 de 2", "2 de 2", etc.
    const repeatedGroups = new Map();
    parsedSpools.forEach(spool => {
      const groupKey = [
        normalizeDh(spool.dh),
        normalizeSector(spool.area),
        spoolTextKey(spool.number),
        spoolCanonicalSubArea(spool.subArea, spool.area)
      ].join('|');
      if (!repeatedGroups.has(groupKey)) repeatedGroups.set(groupKey, []);
      repeatedGroups.get(groupKey).push(spool);
    });

    repeatedGroups.forEach(group => {
      if (group.length > 1) {
        group.forEach((spool, index) => {
          if (!spool.part) spool.part = `${index + 1} de ${group.length}`;
        });
      }
      group.forEach(spool => {
        spool.id = spoolBuildStableId(spool);
      });
    });

    if (!parsedSpools.length) {
      return toast('Nenhum spool válido encontrado nas linhas da planilha.', true);
    }

    // Salva na memória global para importação segura
    window._pendingImportSpools = parsedSpools;

    // Resumo por Data Hall para validação imediata do usuário
    const dhCountMap = {};
    parsedSpools.forEach(s => {
      const dh = normalizeDh(s.dh);
      dhCountMap[dh] = (dhCountMap[dh] || 0) + 1;
    });

    const dhSummaryHtml = Object.entries(dhCountMap).sort((a, b) => {
      const na = parseInt(a[0].replace(/\D/g, ''), 10) || 0;
      const nb = parseInt(b[0].replace(/\D/g, ''), 10) || 0;
      return na - nb;
    }).map(([dh, count]) => `
      <span style="display:inline-flex; align-items:center; gap:6px; background:#e0f2fe; color:#0369a1; padding:4px 10px; border-radius:6px; font-weight:800; font-size:12px; border:1px solid #bae6fd;">
        🏢 <strong>${dh}:</strong> ${count} spools
      </span>
    `).join('');

    const importedLengthCount = spoolKnownLengthCount(parsedSpools);
    const importedLengthTotal = spoolSumLength(parsedSpools);
    const lengthSummaryHtml = `
      <span style="display:inline-flex; align-items:center; gap:6px; background:#ecfdf5; color:#065f46; padding:4px 10px; border-radius:6px; font-weight:800; font-size:12px; border:1px solid #86efac;">
        📏 <strong>Metragem:</strong> ${formatSpoolMeters(importedLengthTotal, '0 m')} em ${importedLengthCount} spools
      </span>`;

    const sectorSummaryHtml = spoolGetAvailableSectors(parsedSpools).map(sector => {
      const count = parsedSpools.filter(spool => spool.area === sector.id).length;
      return `
        <span style="display:inline-flex; align-items:center; gap:6px; background:#f0fdf4; color:#166534; padding:4px 10px; border-radius:6px; font-weight:800; font-size:12px; border:1px solid #bbf7d0;">
          ${sector.icon} <strong>${esc(sector.name)}:</strong> ${count} spools
        </span>
      `;
    }).join('');

    const subAreaSummaryHtml = spoolGetAvailableSubAreas(parsedSpools).map(subArea => {
      const count = parsedSpools.filter(spool =>
        spoolCanonicalSubArea(spool.subArea, spool.area) === subArea.id
      ).length;
      return `
        <span style="display:inline-flex; align-items:center; gap:6px; background:#faf5ff; color:#6b21a8; padding:4px 10px; border-radius:6px; font-weight:800; font-size:12px; border:1px solid #e9d5ff;">
          🗂️ <strong>${esc(subArea.name)}:</strong> ${count} spools
        </span>
      `;
    }).join('');

    const previewContainer = document.getElementById('spoolImportPreviewArea');
    if (previewContainer) {
      previewContainer.innerHTML = `
        <div style="background:#ffffff; border:1.5px solid #cbd5e1; border-radius:10px; padding:16px; margin-top:14px; box-shadow:0 4px 12px rgba(0,0,0,0.06);">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
            <div>
              <strong style="color:#059669; font-size:15px; font-weight:800; display:block;">
                ✅ ${parsedSpools.length} spools identificados com sucesso!
              </strong>
              <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:6px;">
                ${dhSummaryHtml}
                ${sectorSummaryHtml}
                ${subAreaSummaryHtml}
                ${lengthSummaryHtml}
              </div>
            </div>
            <button type="button" class="button button-green" onclick="spoolConfirmImport()" style="font-weight:800; padding:10px 18px;">
              Confirmar & Inserir Spools no Sistema
            </button>
          </div>
          <div style="max-height:280px; overflow-y:auto; border:1px solid #cbd5e1; border-radius:6px; background:#ffffff;">
            <table class="data-table compact" style="margin:0; width:100%;">
              <thead>
                <tr style="background:#f1f5f9;">
                  <th style="width:130px;">TAG / SPOOL</th>
                  <th>DATA HALL (DH)</th>
                  <th>SETOR</th>
                  <th>CLASSIFICAÇÃO</th>
                  <th>DIÂMETRO</th>
                  <th>COMPRIMENTO</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                ${parsedSpools.slice(0, 30).map(s => `
                  <tr>
                    <td>
                      <span class="spool-tag-pill status-${s.status === 'not-started' ? 'pending' : s.status}" style="display:inline-flex; align-items:center; justify-content:center; font-family:monospace; font-size:13px; font-weight:900; padding:4px 10px; border-radius:5px; background:${s.status === 'installed' ? '#059669' : (s.status === 'received' ? '#d97706' : (s.status === 'rejected' ? '#dc2626' : '#0f172a'))}; color:#ffffff; border:1px solid #334155;">
                        ${esc(s.number)}
                      </span>
                      ${s.part ? `<small class="spool-part-badge" style="display:block; width:max-content; margin-top:3px;">${esc(s.part)}</small>` : ''}
                    </td>
                    <td>
                      <strong style="color:#0369a1; font-size:12px; font-weight:800; background:#e0f2fe; padding:2px 8px; border-radius:4px; border:1px solid #bae6fd;">
                        ${esc(normalizeDh(s.dh))}
                      </strong>
                    </td>
                    <td>
                      <strong style="color:#0f172a; font-size:13px;">${esc(spoolSectorDisplayName(s))}</strong>
                      ${s.subArea ? `<small style="display:block; color:#92400e; font-weight:700;">${esc(s.subArea)}</small>` : ''}
                    </td>
                    <td>
                      ${s.type === 'valve'
          ? '<span class="badge-valve">🔘 Válvula</span>'
          : (s.type === 'straight'
            ? '<span class="badge-straight">📏 Trecho Reto</span>'
            : '<span class="badge-branch">📐 Derivação</span>')}
                    </td>
                    <td><strong style="color:#0f172a; font-size:13px;">${esc(s.diameter)}</strong></td>
                    <td><strong style="color:#166534; font-size:13px;">${formatSpoolMeters(spoolLengthMeters(s))}</strong></td>
                    <td>
                      <span style="font-weight:800; font-size:12px; color:${s.status === 'installed' ? '#059669' : (s.status === 'received' ? '#0284c7' : (s.status === 'rejected' ? '#dc2626' : (s.status === 'returned' ? '#ea580c' : '#64748b')))};">
                        ${s.status === 'installed' ? '🟢 Instalado' : (s.status === 'received' ? '🟡 Recebido' : (s.status === 'rejected' ? '🔴 Reprovado' : (s.status === 'returned' ? '↩️ Devolvido' : '⚪ Pendente')))}
                      </span>
                    </td>
                  </tr>
                `).join('')}
                ${parsedSpools.length > 30 ? `<tr><td colspan="7" style="text-align:center; font-weight:700; color:#475569; padding:10px;">... e mais ${parsedSpools.length - 30} spools na planilha</td></tr>` : ''}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

  } catch (err) {
    console.error(err);
    toast('Erro ao processar arquivo Excel: ' + (err.message || err), true);
  }
}

function spoolPrepareImportedRecord(imported, existing = null) {
  const item = { ...imported };
  const importedLength = spoolParseLengthMeters(item.lengthMeters);
  const existingLength = spoolLengthMeters(existing);
  item.lengthMeters = importedLength !== null ? importedLength : (existingLength ?? null);
  const sameStatus = existing?.status === item.status;
  const today = getLocalDateStr();
  const now = new Date().toISOString();
  const user = window.currentUser?.name || 'Pedro Alves';
  const previous = field => sameStatus ? (existing?.[field] || '') : '';
  const timestamp = (date, fallbackTime = '10:00') => date
    ? buildIsoFromLocalDateAndTime(date, fallbackTime)
    : now;

  // Recebimento e historico independente e deve sobreviver a mudancas para
  // Instalado/Reprovado/Devolvido quando a planilha nao o informa novamente.
  if (item.status !== 'not-started' && existing) {
    item.receivedDate = item.receivedDate || existing.receivedDate || '';
    item.receivedAt = item.receivedAt || existing.receivedAt || '';
    item.receivedBy = item.receivedBy || existing.receivedBy || '';
  }

  if (item.status === 'installed') {
    item.installedDate = item.installedDate || previous('installedDate') || today;
    item.installedAt = item.installedAt || previous('installedAt') || timestamp(item.installedDate);
    item.installedBy = item.installedBy || previous('installedBy') || user;
    item.receivedDate = item.receivedDate || item.installedDate;
    item.receivedAt = item.receivedAt || item.installedAt;
    item.receivedBy = item.receivedBy || item.installedBy;
    item.rejectedDate = item.rejectedAt = item.rejectedBy = item.rejectedReason = '';
    item.returnedDate = item.returnedAt = item.returnedBy = item.returnedReason = '';
  } else if (item.status === 'received') {
    item.receivedDate = item.receivedDate || previous('receivedDate') || today;
    item.receivedAt = item.receivedAt || previous('receivedAt') || timestamp(item.receivedDate, '08:00');
    item.receivedBy = item.receivedBy || previous('receivedBy') || user;
    item.installedDate = item.installedAt = item.installedBy = '';
    item.rejectedDate = item.rejectedAt = item.rejectedBy = item.rejectedReason = '';
    item.returnedDate = item.returnedAt = item.returnedBy = item.returnedReason = '';
  } else if (item.status === 'rejected') {
    item.rejectedDate = item.rejectedDate || previous('rejectedDate') || today;
    item.rejectedAt = item.rejectedAt || previous('rejectedAt') || timestamp(item.rejectedDate);
    item.rejectedBy = item.rejectedBy || previous('rejectedBy') || user;
    item.rejectedReason = item.rejectedReason || previous('rejectedReason') || 'Reprovado na importação';
    item.installedDate = item.installedAt = item.installedBy = '';
    item.returnedDate = item.returnedAt = item.returnedBy = item.returnedReason = '';
  } else if (item.status === 'returned') {
    item.returnedDate = item.returnedDate || previous('returnedDate') || today;
    item.returnedAt = item.returnedAt || previous('returnedAt') || timestamp(item.returnedDate);
    item.returnedBy = item.returnedBy || previous('returnedBy') || user;
    item.returnedReason = item.returnedReason || previous('returnedReason') || 'Devolvido na importação';
    item.installedDate = item.installedAt = item.installedBy = '';
    item.rejectedDate = item.rejectedAt = item.rejectedBy = item.rejectedReason = '';
  } else {
    item.receivedDate = item.receivedAt = item.receivedBy = '';
    item.installedDate = item.installedAt = item.installedBy = '';
    item.rejectedDate = item.rejectedAt = item.rejectedBy = item.rejectedReason = '';
    item.returnedDate = item.returnedAt = item.returnedBy = item.returnedReason = '';
  }
  return item;
}

function spoolConfirmImport(importedSpools) {
  const importedList = importedSpools || window._pendingImportSpools;
  if (!Array.isArray(importedList) || !importedList.length) {
    return toast('Nenhum spool para importar.', true);
  }

  const mode = document.querySelector('input[name="spoolImportMode"]:checked')?.value || 'merge';
  const defaultDh = normalizeDh(document.getElementById('spoolImportDefaultDh')?.value || 'DH 04');
  const previousSpools = spoolDb.map(item => ({ ...item }));
  const previousByKey = new Map(previousSpools.map(item => [spoolRecordKey(item), item]));
  const list = importedList.map(item => spoolPrepareImportedRecord(item, previousByKey.get(spoolRecordKey(item))));

  if (mode === 'replace_all') {
    spoolDb = list;
  } else if (mode === 'replace_selected_dh') {
    // Apaga apenas o DH padrão selecionado no modal
    spoolDb = spoolDb.filter(s => normalizeDh(s.dh) !== defaultDh);
    const itemsToAdd = list.map(s => ({
      ...s,
      dh: s.dh ? normalizeDh(s.dh) : defaultDh
    })).filter(s => normalizeDh(s.dh) === defaultDh);
    spoolDb.push(...itemsToAdd);
  } else if (mode === 'replace_dhs_in_sheet') {
    // Substitui apenas os DHs que aparecem na planilha importada
    const sheetDhs = [...new Set(list.map(s => normalizeDh(s.dh)))];
    spoolDb = spoolDb.filter(s => !sheetDhs.includes(normalizeDh(s.dh)));
    spoolDb.push(...list);
  } else {
    // merge: atualiza existentes ou adiciona novos
    list.forEach(imp => {
      // A mesma TAG pode existir em partes, circuitos e subáreas diferentes.
      // Usa a mesma identidade composta adotada pelo cadastro e pela sincronização.
      const importedKey = spoolRecordKey(imp);
      const existing = spoolDb.find(s => spoolRecordKey(s) === importedKey);
      if (existing) {
        existing.type = imp.type;
        existing.diameter = imp.diameter;
        if (spoolParseLengthMeters(imp.lengthMeters) !== null) existing.lengthMeters = spoolParseLengthMeters(imp.lengthMeters);
        existing.status = imp.status;
        if (imp.sectorName) existing.sectorName = imp.sectorName;
        if (imp.part) existing.part = imp.part;
        if (imp.subArea) existing.subArea = imp.subArea;
        if (imp.notes) existing.notes = imp.notes;
        if (imp.status === 'installed') {
          existing.installedDate = imp.installedDate || existing.installedDate || new Date().toISOString().slice(0, 10);
          existing.installedAt = imp.installedAt || existing.installedAt || new Date().toISOString();
          existing.installedBy = imp.installedBy || existing.installedBy || (currentUser?.name || 'Pedro Alves');
          existing.receivedDate = imp.receivedDate || existing.receivedDate || existing.installedDate;
          existing.receivedAt = imp.receivedAt || existing.receivedAt || existing.installedAt;
          existing.receivedBy = imp.receivedBy || existing.receivedBy || existing.installedBy;
          existing.rejectedDate = '';
          existing.rejectedAt = '';
          existing.rejectedBy = '';
          existing.rejectedReason = '';
          existing.returnedDate = '';
          existing.returnedAt = '';
          existing.returnedBy = '';
          existing.returnedReason = '';
        } else if (imp.status === 'received') {
          existing.receivedDate = imp.receivedDate || existing.receivedDate || new Date().toISOString().slice(0, 10);
          existing.receivedAt = imp.receivedAt || existing.receivedAt || new Date().toISOString();
          existing.receivedBy = imp.receivedBy || existing.receivedBy || (currentUser?.name || 'Pedro Alves');
          existing.installedDate = '';
          existing.installedAt = '';
          existing.installedBy = '';
          existing.rejectedDate = '';
          existing.rejectedAt = '';
          existing.rejectedBy = '';
          existing.rejectedReason = '';
          existing.returnedDate = '';
          existing.returnedAt = '';
          existing.returnedBy = '';
          existing.returnedReason = '';
        } else if (imp.status === 'rejected') {
          existing.rejectedDate = imp.rejectedDate || existing.rejectedDate || new Date().toISOString().slice(0, 10);
          existing.rejectedAt = imp.rejectedAt || existing.rejectedAt || new Date().toISOString();
          existing.rejectedBy = imp.rejectedBy || existing.rejectedBy || (currentUser?.name || 'Pedro Alves');
          existing.rejectedReason = imp.rejectedReason || existing.rejectedReason || 'Reprovado na importação';
          existing.installedDate = '';
          existing.installedAt = '';
          existing.installedBy = '';
          existing.returnedDate = '';
          existing.returnedAt = '';
          existing.returnedBy = '';
          existing.returnedReason = '';
        } else if (imp.status === 'returned') {
          existing.returnedDate = imp.returnedDate || existing.returnedDate || new Date().toISOString().slice(0, 10);
          existing.returnedAt = imp.returnedAt || existing.returnedAt || new Date().toISOString();
          existing.returnedBy = imp.returnedBy || existing.returnedBy || (currentUser?.name || 'Pedro Alves');
          existing.returnedReason = imp.returnedReason || existing.returnedReason || 'Devolvido na importação';
          existing.installedDate = '';
          existing.installedAt = '';
          existing.installedBy = '';
        } else {
          existing.receivedDate = '';
          existing.receivedAt = '';
          existing.receivedBy = '';
          existing.installedDate = '';
          existing.installedAt = '';
          existing.installedBy = '';
          existing.rejectedDate = '';
          existing.rejectedAt = '';
          existing.rejectedBy = '';
          existing.rejectedReason = '';
          existing.returnedDate = '';
          existing.returnedAt = '';
          existing.returnedBy = '';
          existing.returnedReason = '';
        }
        if (imp.notes) existing.notes = imp.notes;
      } else {
        spoolDb.push(imp);
      }
    });
  }

  const previousKeys = new Set(previousSpools.map(spoolRecordKey));
  const nextKeys = new Set(spoolDb.map(spoolRecordKey));
  const removedCount = Array.from(previousKeys).filter(key => !nextKeys.has(key)).length;
  const destructiveMode = mode !== 'merge' && removedCount > 0;
  if (destructiveMode && !confirm(
    `ATENÇÃO: esta importação removerá ${removedCount} spool(s) que já estão cadastrados.\n\n` +
    'Um backup de recuperação será criado. Deseja realmente substituir esses registros?'
  )) {
    spoolDb = previousSpools;
    return toast('Importação cancelada. Nenhum spool foi removido.', true);
  }

  // Visualização padrão: Todos os DHs e todos os setores para conferência total
  spoolActiveSector = 'all';
  spoolActiveSubArea = 'all';
  spoolActiveDh = 'ALL';
  localStorage.setItem('obraflow_spool_active_dh', 'ALL');
  localStorage.setItem('obraflow_spool_active_sector', 'all');
  localStorage.setItem('obraflow_spool_active_subarea', 'all');

  spoolSelectedIds.clear();
  spoolMultiSelectMode = false;

  const saved = spoolSaveAll(spoolDb, {
    allowMassDelete: destructiveMode,
    reason: `importacao-${mode}`
  });
  if (!saved) {
    spoolDb = previousSpools;
    renderSpools();
    return;
  }
  closeModal();
  renderSpools();

  const dhSummary = [...new Set(list.map(s => normalizeDh(s.dh)))].join(', ');
  toast(`🎉 ${list.length} spools importados com sucesso (${dhSummary})!`);
}

function spoolDeleteItem(spoolId) {
  const item = spoolDb.find(s => s.id === spoolId || s.number === spoolId);
  if (!item) return toast('Spool não encontrado.', true);

  if (!confirm(`Deseja realmente excluir o spool ${item.number} (${item.dh} · ${spoolSectorDisplayName(item)})?`)) {
    return;
  }

  spoolDb = spoolDb.filter(s => s.id !== item.id);
  spoolSaveAll(spoolDb);
  renderSpools();
  toast(`🗑️ Spool ${item.number} excluído com sucesso.`);
}

function spoolClearDh(dhName) {
  const norm = normalizeDh(dhName);
  const items = spoolDb.filter(s => normalizeDh(s.dh) === norm);
  if (!items.length) return toast(`Não há spools cadastrados no ${norm}.`, true);

  const ids = new Set(items.map(item => item.id));
  spoolRequestProtectedDelete({
    title: `Excluir todos os spools do ${norm}?`,
    description: `Serão excluídos permanentemente ${items.length} spool(s) do ${norm}. Um backup local de recuperação será criado antes da alteração.`,
    count: items.length,
    itemLabel: items.length === 1 ? 'spool' : 'spools',
    action: () => {
      spoolDb = spoolDb.filter(item => !ids.has(item.id));
      spoolSaveAll(spoolDb, { allowMassDelete: true, reason: `exclusao-${norm}` });
      renderSpools();
      toast(`🗑️ ${items.length} spool(s) do ${norm} excluído(s) com senha confirmada.`);
    }
  });
}

/* ==========================================================================
   SELEÇÃO EM MASSA & AÇÕES EM LOTE (EXCLUSÃO / STATUS)
   ========================================================================== */

function spoolVisibleIdSet() {
  return new Set(spoolFilterList(spoolDb).map(item => item.id));
}

function spoolGetSelectedIds({ visibleOnly = false } = {}) {
  const validIds = new Set(spoolDb.map(s => s.id));
  spoolSelectedIds = new Set(Array.from(spoolSelectedIds).filter(id => validIds.has(id)));
  if (!visibleOnly) return Array.from(spoolSelectedIds);
  const visibleIds = spoolVisibleIdSet();
  return Array.from(spoolSelectedIds).filter(id => visibleIds.has(id));
}

function spoolKeepOnlyVisibleSelection() {
  const visibleIds = spoolVisibleIdSet();
  spoolSelectedIds = new Set(Array.from(spoolSelectedIds).filter(id => visibleIds.has(id)));
  return spoolSelectedIds.size;
}

function spoolSetSelectionFromCheckbox(checkbox) {
  if (!checkbox?.value) return;
  if (checkbox.checked) {
    spoolSelectedIds.add(checkbox.value);
  } else {
    spoolSelectedIds.delete(checkbox.value);
  }
  spoolUpdateSelection();
}

function spoolUpdateSelection() {
  const ids = spoolGetSelectedIds();
  const selectedSet = new Set(ids);
  const bar = document.getElementById('spoolBatchBar');
  const countEl = document.getElementById('spoolBatchCount');
  const headerCb = document.getElementById('selectAllSpools');
  const allChecks = document.querySelectorAll('.spool-select-check');
  const banner = document.getElementById('spoolTableBatchBanner');
  const bannerCount = document.getElementById('spoolBannerCount');

  // Mantém cartões, mapa e tabela sincronizados com a mesma seleção em memória.
  allChecks.forEach(cb => {
    cb.checked = selectedSet.has(cb.value);
  });
  spoolSyncCardSelectionUI();

  // Atualiza estado do checkbox mestre no cabeçalho
  if (headerCb && allChecks.length > 0) {
    const visibleSelectedCount = Array.from(allChecks).filter(cb => selectedSet.has(cb.value)).length;
    headerCb.checked = visibleSelectedCount === allChecks.length;
    headerCb.indeterminate = visibleSelectedCount > 0 && visibleSelectedCount < allChecks.length;
  }

  // Atualiza barra flutuante
  if (bar && countEl) {
    if (ids.length > 0) {
      bar.style.display = 'flex';
      countEl.textContent = `${ids.length} spool(s) selecionado(s)`;
    } else {
      bar.style.display = 'none';
    }
  }

  // Atualiza banner de destaque acima da tabela
  if (banner && bannerCount) {
    if (ids.length > 0) {
      banner.style.display = 'flex';
      bannerCount.textContent = `✓ ${ids.length} spool(s) selecionado(s)`;
    } else {
      banner.style.display = 'none';
    }
  }

  // Destaca as linhas selecionadas com fundo suave
  allChecks.forEach(cb => {
    const tr = cb.closest('tr');
    if (tr) {
      tr.style.backgroundColor = cb.checked ? '#fef2f2' : '';
    }
  });
}

function spoolToggleSelectAll(headerCheckbox) {
  const isChecked = typeof headerCheckbox === 'boolean' ? headerCheckbox : headerCheckbox.checked;
  const checks = document.querySelectorAll('.spool-select-check');
  // A seleção em lote pertence ao resultado visível. Itens ocultos por um
  // filtro anterior nunca podem continuar marcados silenciosamente.
  if (isChecked) spoolSelectedIds.clear();
  checks.forEach(cb => {
    if (isChecked) spoolSelectedIds.add(cb.value);
    else spoolSelectedIds.delete(cb.value);
  });
  spoolUpdateSelection();
}

function spoolClearSelection() {
  spoolSelectedIds.clear();
  const headerCb = document.getElementById('selectAllSpools');
  if (headerCb) {
    headerCb.checked = false;
    headerCb.indeterminate = false;
  }
  spoolUpdateSelection();
}

function spoolOpenBulkEdit() {
  const ids = spoolGetSelectedIds({ visibleOnly: true });
  if (!ids.length) return toast('Selecione ao menos um spool para editar.', true);

  const idSet = new Set(ids);
  const selectedItems = spoolDb.filter(s => idSet.has(s.id));
  const commonValue = key => {
    const values = [...new Set(selectedItems.map(item => String(item?.[key] || '').trim()))];
    return values.length === 1 ? values[0] : '';
  };
  const commonDiameter = commonValue('diameter');
  const selectedLengths = [...new Set(selectedItems.map(item => spoolLengthMeters(item)).filter(value => value !== null))];
  const commonLength = selectedLengths.length === 1 ? selectedLengths[0] : '';
  const commonDh = commonValue('dh');
  const commonSector = commonValue('area');
  const commonType = commonValue('type');
  const commonSubArea = commonValue('subArea');
  const availableDiameters = [...new Set([
    '1/2"', '3/4"', '1"', '1.1/2"', '2"', '2.1/2"', '3"', '4"', '6"', '8"', '10"', '12"',
    ...spoolDb.map(s => spoolNormalizeDiameter(s.diameter)).filter(Boolean)
  ])].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  const availableDhs = [...new Set([
    ...SPOOL_DROPDOWN_DHS,
    ...spoolDb.map(s => normalizeDh(s.dh)).filter(Boolean)
  ])].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  const availableSectors = spoolGetAvailableSectors(spoolDb);

  const fieldStyle = 'gap:10px; align-items:center; padding:11px 12px; border:1px solid #dbe4ee; border-radius:9px; background:#ffffff;';
  const controlStyle = 'width:100%; min-height:38px; padding:7px 10px; border:1.5px solid #cbd5e1; border-radius:7px; background:#ffffff; color:#0f172a; font-weight:700;';

  modal(`
    <form onsubmit="spoolConfirmBulkEdit(event)">
      ${modalHead('Editar Spools Selecionados', `${ids.length} spool(s) serão atualizados ao mesmo tempo`)}
      <div class="modal-body" style="display:grid; gap:14px; background:#f8fafc; color:#0f172a;">
        <div style="padding:12px 14px; border:1.5px solid #93c5fd; border-radius:10px; background:#eff6ff;">
          <strong style="display:block; color:#1d4ed8; font-size:13px;">✏️ Edição em massa de ${ids.length} spools</strong>
          <small style="display:block; margin-top:3px; color:#475569; font-weight:600; line-height:1.45;">Somente os campos marcados abaixo serão alterados. Status, datas, responsáveis e observações serão preservados.</small>
        </div>

        <div style="display:grid; gap:8px;">
          <div class="spool-bulk-edit-row" style="${fieldStyle} border-color:#60a5fa; background:#eff6ff;">
            <input type="checkbox" id="spoolBulkUseDiameter" checked onchange="document.getElementById('spoolBulkDiameter').disabled = !this.checked" style="width:18px; height:18px; cursor:pointer;">
            <span><strong style="display:block; font-size:12px; color:#1e3a8a;">DIÂMETRO</strong><small style="color:#64748b;">Campo principal</small></span>
            <span>
              <input id="spoolBulkDiameter" list="spoolBulkDiameterOptions" required value="${esc(commonDiameter)}" placeholder="Ex.: 10, 10 pol ou 10\"" style="${controlStyle}">
              <datalist id="spoolBulkDiameterOptions">${availableDiameters.map(value => `<option value="${esc(value)}"></option>`).join('')}</datalist>
              <small style="display:block; margin-top:4px; color:#64748b;">Você pode digitar <strong>10</strong>; o sistema salvará como <strong>10&quot;</strong>.</small>
            </span>
          </div>

          <div class="spool-bulk-edit-row" style="${fieldStyle} border-color:#86efac; background:#f0fdf4;">
            <input type="checkbox" id="spoolBulkUseLength" onchange="document.getElementById('spoolBulkLength').disabled = !this.checked" style="width:18px; height:18px; cursor:pointer;">
            <span><strong style="display:block; font-size:12px; color:#166534;">COMPRIMENTO (m)</strong><small style="color:#64748b;">Metragem opcional</small></span>
            <span>
              <input id="spoolBulkLength" type="number" min="0" step="0.001" inputmode="decimal" disabled value="${esc(commonLength)}" placeholder="Ex.: 5,418" style="${controlStyle}">
              <small style="display:block; margin-top:4px; color:#64748b;">Aplicará a mesma metragem aos spools selecionados.</small>
            </span>
          </div>

          <div class="spool-bulk-edit-row" style="${fieldStyle}">
            <input type="checkbox" id="spoolBulkUseDh" onchange="document.getElementById('spoolBulkDh').disabled = !this.checked" style="width:18px; height:18px; cursor:pointer;">
            <span><strong style="display:block; font-size:12px;">DATA HALL</strong><small style="color:#64748b;">Opcional</small></span>
            <select id="spoolBulkDh" required disabled style="${controlStyle}">${commonDh ? '' : '<option value="" selected>Selecione o Data Hall...</option>'}${availableDhs.map(value => `<option value="${esc(value)}" ${commonDh && value === normalizeDh(commonDh) ? 'selected' : ''}>${esc(value)}</option>`).join('')}</select>
          </div>

          <div class="spool-bulk-edit-row" style="${fieldStyle}">
            <input type="checkbox" id="spoolBulkUseSector" onchange="document.getElementById('spoolBulkSector').disabled = !this.checked" style="width:18px; height:18px; cursor:pointer;">
            <span><strong style="display:block; font-size:12px;">SETOR</strong><small style="color:#64748b;">Opcional</small></span>
            <select id="spoolBulkSector" required disabled style="${controlStyle}">${commonSector ? '' : '<option value="" selected>Selecione o setor...</option>'}${availableSectors.map(sector => `<option value="${esc(sector.id)}" ${sector.id === commonSector ? 'selected' : ''}>${sector.icon || '📍'} ${esc(sector.name)}</option>`).join('')}</select>
          </div>

          <div class="spool-bulk-edit-row" style="${fieldStyle}">
            <input type="checkbox" id="spoolBulkUseType" onchange="document.getElementById('spoolBulkType').disabled = !this.checked" style="width:18px; height:18px; cursor:pointer;">
            <span><strong style="display:block; font-size:12px;">CLASSIFICAÇÃO</strong><small style="color:#64748b;">Opcional</small></span>
            <select id="spoolBulkType" required disabled style="${controlStyle}">
              ${commonType ? '' : '<option value="" selected>Selecione a classificação...</option>'}
              <option value="straight" ${commonType === 'straight' ? 'selected' : ''}>📏 Trecho Reto (Linha)</option>
              <option value="branch" ${commonType === 'branch' ? 'selected' : ''}>📐 Derivação (Ramal)</option>
              <option value="valve" ${commonType === 'valve' ? 'selected' : ''}>🔘 Válvula</option>
            </select>
          </div>

          <div class="spool-bulk-edit-row" style="${fieldStyle}">
            <input type="checkbox" id="spoolBulkUseSubArea" onchange="document.getElementById('spoolBulkSubArea').disabled = !this.checked" style="width:18px; height:18px; cursor:pointer;">
            <span><strong style="display:block; font-size:12px;">SUBÁREA / LOCAL</strong><small style="color:#64748b;">Opcional</small></span>
            <span>
              <input id="spoolBulkSubArea" disabled value="${esc(commonSubArea)}" placeholder="Ex.: Barramento / Coletor CAG" style="${controlStyle}">
              <small style="display:block; margin-top:4px; color:#64748b;">Se marcado e deixado vazio, limpa a subárea dos selecionados.</small>
            </span>
          </div>
        </div>
      </div>
      <div class="modal-foot" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
        <button type="button" class="button button-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" class="button" style="background:#2563eb; color:#ffffff; font-weight:800; border:none;">
          💾 Aplicar aos ${ids.length} Spools
        </button>
      </div>
    </form>
  `, 'modal-medium');
}

function spoolConfirmBulkEdit(event) {
  event.preventDefault();
  const ids = spoolGetSelectedIds({ visibleOnly: true });
  if (!ids.length) {
    closeModal();
    return toast('A seleção não está mais disponível.', true);
  }

  const changes = {};
  const summary = [];
  if (document.getElementById('spoolBulkUseDiameter')?.checked) {
    const diameter = spoolNormalizeDiameter(document.getElementById('spoolBulkDiameter')?.value);
    if (!diameter) return toast('Informe o novo diâmetro.', true);
    changes.diameter = diameter;
    summary.push(`Diâmetro: ${diameter}`);
  }
  if (document.getElementById('spoolBulkUseLength')?.checked) {
    const lengthMeters = spoolParseLengthMeters(document.getElementById('spoolBulkLength')?.value);
    if (lengthMeters === null) return toast('Informe um comprimento válido em metros.', true);
    changes.lengthMeters = lengthMeters;
    summary.push(`Comprimento: ${formatSpoolMeters(lengthMeters)}`);
  }
  if (document.getElementById('spoolBulkUseDh')?.checked) {
    const dh = normalizeDh(document.getElementById('spoolBulkDh')?.value);
    changes.dh = dh;
    summary.push(`Data Hall: ${dh}`);
  }
  if (document.getElementById('spoolBulkUseSector')?.checked) {
    const area = normalizeSector(document.getElementById('spoolBulkSector')?.value);
    const sectorMeta = spoolGetSectorMeta(area, spoolDb);
    changes.area = area;
    changes.sectorName = sectorMeta.name;
    summary.push(`Setor: ${sectorMeta.name}`);
  }
  if (document.getElementById('spoolBulkUseType')?.checked) {
    const type = document.getElementById('spoolBulkType')?.value || '';
    if (!['straight', 'branch', 'valve'].includes(type)) return toast('Selecione uma classificação válida.', true);
    changes.type = type;
    summary.push(`Classificação: ${type === 'straight' ? 'Trecho Reto' : (type === 'branch' ? 'Derivação' : 'Válvula')}`);
  }
  if (document.getElementById('spoolBulkUseSubArea')?.checked) {
    const subArea = String(document.getElementById('spoolBulkSubArea')?.value || '').trim();
    changes.subArea = subArea;
    summary.push(`Subárea: ${subArea || 'limpar'}`);
  }

  if (!summary.length) return toast('Marque ao menos um campo para alterar.', true);
  if (!confirm(`Aplicar estas alterações em ${ids.length} spool(s)?\n\n${summary.join('\n')}`)) return;

  const idSet = new Set(ids);
  spoolDb = spoolDb.map(spool => idSet.has(spool.id) ? { ...spool, ...changes } : spool);
  spoolSaveAll(spoolDb);
  spoolSelectedIds.clear();
  spoolMultiSelectMode = false;
  closeModal();
  renderSpools();
  toast(`✅ ${ids.length} spool(s) atualizados em massa · ${summary.join(' · ')}`);
}

function spoolToggleBulkDateRow(key, checked) {
  const fieldMap = {
    rec: ['spoolBulkRecDate', 'spoolBulkRecTime'],
    inst: ['spoolBulkInstDate', 'spoolBulkInstTime'],
    rej: ['spoolBulkRejDate', 'spoolBulkRejTime', 'spoolBulkRejReason'],
    ret: ['spoolBulkReturnDate', 'spoolBulkReturnTime', 'spoolBulkReturnReason'],
    resp: ['spoolBulkResp']
  };
  (fieldMap[key] || []).forEach(id => {
    const el = document.getElementById(id);
    if (el) el.disabled = !checked;
  });
}

function spoolBulkDatesQuickFill(mode) {
  const today = getLocalDateStr();
  const curTime = getLocalTimeStr();
  const setCheck = (id, key, val) => {
    const cb = document.getElementById(id);
    if (cb) {
      cb.checked = val;
      spoolToggleBulkDateRow(key, val);
    }
  };
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };

  if (mode === 'received-today') {
    setCheck('spoolBulkUseRecDate', 'rec', true);
    setVal('spoolBulkRecDate', today);
    setVal('spoolBulkRecTime', curTime);
  } else if (mode === 'installed-today') {
    setCheck('spoolBulkUseInstDate', 'inst', true);
    setVal('spoolBulkInstDate', today);
    setVal('spoolBulkInstTime', curTime);
  } else if (mode === 'match-rec-inst') {
    const instDate = document.getElementById('spoolBulkInstDate')?.value || '';
    const recDate = document.getElementById('spoolBulkRecDate')?.value || '';
    const targetDate = instDate || recDate || today;
    const targetTime = document.getElementById('spoolBulkInstTime')?.value || document.getElementById('spoolBulkRecTime')?.value || '';
    setCheck('spoolBulkUseRecDate', 'rec', true);
    setCheck('spoolBulkUseInstDate', 'inst', true);
    setVal('spoolBulkRecDate', targetDate);
    setVal('spoolBulkInstDate', targetDate);
    if (targetTime) {
      setVal('spoolBulkRecTime', targetTime);
      setVal('spoolBulkInstTime', targetTime);
    }
    toast(`Datas de recebimento e instalação igualadas para ${formatSpoolDateDisplay(targetDate)}.`);
  } else if (mode === 'clear-all') {
    setCheck('spoolBulkUseRecDate', 'rec', true);
    setCheck('spoolBulkUseInstDate', 'inst', true);
    setCheck('spoolBulkUseRejDate', 'rej', true);
    setCheck('spoolBulkUseReturnDate', 'ret', true);
    ['spoolBulkRecDate', 'spoolBulkRecTime', 'spoolBulkInstDate', 'spoolBulkInstTime', 'spoolBulkRejDate', 'spoolBulkRejTime', 'spoolBulkRejReason', 'spoolBulkReturnDate', 'spoolBulkReturnTime', 'spoolBulkReturnReason']
      .forEach(id => setVal(id, ''));
    toast('Todas as datas foram marcadas para limpeza (status voltará para Pendente ao aplicar).');
  }
}

function spoolOpenBulkDates() {
  const ids = spoolGetSelectedIds({ visibleOnly: true });
  if (!ids.length) return toast('Selecione ao menos um spool para alterar datas.', true);

  const idSet = new Set(ids);
  const selectedItems = spoolDb.filter(s => idSet.has(s.id));
  const commonValue = key => {
    const values = [...new Set(selectedItems.map(item => String(item?.[key] || '').trim()))];
    return values.length === 1 ? values[0] : '';
  };

  const commonRecDate = commonValue('receivedDate');
  const commonInstDate = commonValue('installedDate');
  const commonRejDate = commonValue('rejectedDate');
  const commonRejReason = commonValue('rejectedReason');
  const commonReturnDate = commonValue('returnedDate');
  const commonReturnReason = commonValue('returnedReason');
  const commonResp = [...new Set(selectedItems.map(s => String(s.installedBy || s.receivedBy || s.rejectedBy || s.returnedBy || '').trim()).filter(Boolean))];
  const initialResp = commonResp.length === 1 ? commonResp[0] : '';

  const previewTags = selectedItems.slice(0, 6).map(s => esc(spoolDisplayNumber(s))).join(', ')
    + (selectedItems.length > 6 ? ` e +${selectedItems.length - 6}` : '');

  const inputStyle = 'width:100%; padding:8px 10px; border-radius:6px; border:1.5px solid #cbd5e1; font-weight:700; background:#ffffff; color:#0f172a;';

  modal(`
    <form onsubmit="spoolConfirmBulkDates(event)">
      ${modalHead('Alterar Datas em Lote', `${ids.length} spool(s) selecionado(s)`)}
      <div class="modal-body" style="display:grid; gap:12px; background:#f8fafc; color:#0f172a;">
        <div style="padding:11px 14px; border:1.5px solid #5eead4; border-radius:10px; background:#f0fdfa;">
          <strong style="display:block; color:#0f766e; font-size:13px;">📅 Alteração de datas em ${ids.length} spool(s)</strong>
          <small style="display:block; margin-top:3px; color:#475569; font-weight:600; line-height:1.45;">
            Marque apenas as datas que deseja alterar. Campos desmarcados mantêm o valor atual de cada spool. Se marcar um campo e deixá-lo vazio, essa data será limpa.
          </small>
          <small style="display:block; margin-top:4px; color:#0f766e; font-weight:700;">Seleção: ${previewTags}</small>
        </div>

        <!-- 1. RECEBIMENTO -->
        <div style="background:#f0f9ff; border:1.5px solid #7dd3fc; border-radius:10px; padding:12px 14px;">
          <label style="display:flex; align-items:center; gap:8px; cursor:pointer; margin-bottom:8px;">
            <input type="checkbox" id="spoolBulkUseRecDate" onchange="spoolToggleBulkDateRow('rec', this.checked)" style="width:18px; height:18px; cursor:pointer;">
            <strong style="font-size:13px; color:#0369a1;">🟡 1. Data de Recebimento na Obra</strong>
          </label>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <div>
              <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Nova Data:</label>
              <input type="date" id="spoolBulkRecDate" disabled value="${esc(commonRecDate)}" style="${inputStyle}">
            </div>
            <div>
              <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Horário (opcional):</label>
              <input type="time" id="spoolBulkRecTime" disabled value="" style="${inputStyle}">
            </div>
          </div>
        </div>

        <!-- 2. INSTALAÇÃO -->
        <div style="background:#f0fdf4; border:1.5px solid #86efac; border-radius:10px; padding:12px 14px;">
          <label style="display:flex; align-items:center; gap:8px; cursor:pointer; margin-bottom:8px;">
            <input type="checkbox" id="spoolBulkUseInstDate" onchange="spoolToggleBulkDateRow('inst', this.checked)" style="width:18px; height:18px; cursor:pointer;">
            <strong style="font-size:13px; color:#065f46;">🟢 2. Data de Instalação / Montagem</strong>
          </label>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <div>
              <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Nova Data:</label>
              <input type="date" id="spoolBulkInstDate" disabled value="${esc(commonInstDate)}" style="${inputStyle}">
            </div>
            <div>
              <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Horário (opcional):</label>
              <input type="time" id="spoolBulkInstTime" disabled value="" style="${inputStyle}">
            </div>
          </div>
          <small style="display:block; margin-top:5px; color:#047857; font-size:11px; font-weight:600;">Se algum spool ainda não tiver data de recebimento, ela será preenchida com esta mesma data.</small>
        </div>

        <!-- 3. REPROVAÇÃO -->
        <div style="background:#fef2f2; border:1.5px solid #fca5a5; border-radius:10px; padding:12px 14px;">
          <label style="display:flex; align-items:center; gap:8px; cursor:pointer; margin-bottom:8px;">
            <input type="checkbox" id="spoolBulkUseRejDate" onchange="spoolToggleBulkDateRow('rej', this.checked)" style="width:18px; height:18px; cursor:pointer;">
            <strong style="font-size:13px; color:#b91c1c;">🔴 3. Data de Reprovação / Quarentena</strong>
          </label>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:8px;">
            <div>
              <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Nova Data:</label>
              <input type="date" id="spoolBulkRejDate" disabled value="${esc(commonRejDate)}" style="${inputStyle}">
            </div>
            <div>
              <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Horário (opcional):</label>
              <input type="time" id="spoolBulkRejTime" disabled value="" style="${inputStyle}">
            </div>
          </div>
          <div>
            <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Motivo da Reprovação (deixe vazio para manter o motivo atual de cada spool):</label>
            <input type="text" id="spoolBulkRejReason" disabled value="${esc(commonRejReason)}" placeholder="Ex.: Defeito de solda, dimensional incorreto..." style="${inputStyle}">
          </div>
        </div>

        <!-- 4. DEVOLUÇÃO -->
        <div style="background:#fff7ed; border:1.5px solid #fdba74; border-radius:10px; padding:12px 14px;">
          <label style="display:flex; align-items:center; gap:8px; cursor:pointer; margin-bottom:8px;">
            <input type="checkbox" id="spoolBulkUseReturnDate" onchange="spoolToggleBulkDateRow('ret', this.checked)" style="width:18px; height:18px; cursor:pointer;">
            <strong style="font-size:13px; color:#9a3412;">↩️ 4. Data de Devolução</strong>
          </label>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:8px;">
            <div>
              <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Nova Data:</label>
              <input type="date" id="spoolBulkReturnDate" disabled value="${esc(commonReturnDate)}" style="${inputStyle}">
            </div>
            <div>
              <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Horário (opcional):</label>
              <input type="time" id="spoolBulkReturnTime" disabled value="" style="${inputStyle}">
            </div>
          </div>
          <div>
            <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Motivo da Devolução (deixe vazio para manter o motivo atual de cada spool):</label>
            <input type="text" id="spoolBulkReturnReason" disabled value="${esc(commonReturnReason)}" placeholder="Ex.: Devolvido para fábrica / ajuste..." style="${inputStyle}">
          </div>
        </div>

        <!-- 5. RESPONSÁVEL OPCIONAL -->
        <div style="background:#ffffff; border:1.5px solid #cbd5e1; border-radius:10px; padding:12px 14px;">
          <label style="display:flex; align-items:center; gap:8px; cursor:pointer; margin-bottom:8px;">
            <input type="checkbox" id="spoolBulkUseResp" onchange="spoolToggleBulkDateRow('resp', this.checked)" style="width:18px; height:18px; cursor:pointer;">
            <strong style="font-size:13px; color:#1e293b;">👤 Alterar Responsável pelo Apontamento (opcional)</strong>
          </label>
          <input type="text" id="spoolBulkResp" disabled value="${esc(initialResp)}" placeholder="Ex.: Pedro Alves, Equipe HVAC..." style="${inputStyle}">
        </div>

        <!-- ATALHOS RÁPIDOS -->
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="button compact" style="background:#0284c7; color:#ffffff; font-weight:700; border:none;" onclick="spoolBulkDatesQuickFill('received-today')">
            🟡 Recebido Hoje
          </button>
          <button type="button" class="button button-green compact" style="font-weight:700;" onclick="spoolBulkDatesQuickFill('installed-today')">
            🟢 Instalado Hoje
          </button>
          <button type="button" class="button button-dark compact" style="font-weight:700;" onclick="spoolBulkDatesQuickFill('match-rec-inst')">
            📅 Igualar Rec. = Inst.
          </button>
          <button type="button" class="button button-outline compact" style="color:#dc2626; border-color:#fca5a5; font-weight:700;" onclick="spoolBulkDatesQuickFill('clear-all')">
            🧹 Limpar Todas (Pendente)
          </button>
        </div>
      </div>

      <div class="modal-foot" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
        <button type="button" class="button button-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" class="button" style="background:#0f766e; color:#ffffff; font-weight:800; border:none;">
          💾 Aplicar Datas em ${ids.length} Spools
        </button>
      </div>
    </form>
  `, 'modal-medium');
}

function spoolConfirmBulkDates(event) {
  event.preventDefault();
  const ids = spoolGetSelectedIds({ visibleOnly: true });
  if (!ids.length) {
    closeModal();
    return toast('A seleção não está mais disponível.', true);
  }

  const useRecDate = Boolean(document.getElementById('spoolBulkUseRecDate')?.checked);
  const useInstDate = Boolean(document.getElementById('spoolBulkUseInstDate')?.checked);
  const useRejDate = Boolean(document.getElementById('spoolBulkUseRejDate')?.checked);
  const useReturnDate = Boolean(document.getElementById('spoolBulkUseReturnDate')?.checked);
  const useResp = Boolean(document.getElementById('spoolBulkUseResp')?.checked);

  if (!useRecDate && !useInstDate && !useRejDate && !useReturnDate && !useResp) {
    return toast('Marque ao menos um campo de data ou responsável para alterar.', true);
  }

  const recDate = document.getElementById('spoolBulkRecDate')?.value || '';
  const recTime = document.getElementById('spoolBulkRecTime')?.value || '';
  const instDate = document.getElementById('spoolBulkInstDate')?.value || '';
  const instTime = document.getElementById('spoolBulkInstTime')?.value || '';
  const rejDate = document.getElementById('spoolBulkRejDate')?.value || '';
  const rejTime = document.getElementById('spoolBulkRejTime')?.value || '';
  const rejReason = (document.getElementById('spoolBulkRejReason')?.value || '').trim();
  const returnDate = document.getElementById('spoolBulkReturnDate')?.value || '';
  const returnTime = document.getElementById('spoolBulkReturnTime')?.value || '';
  const returnReason = (document.getElementById('spoolBulkReturnReason')?.value || '').trim();
  const resp = (document.getElementById('spoolBulkResp')?.value || '').trim();

  const idSet = new Set(ids);
  const selectedItems = spoolDb.filter(s => idSet.has(s.id));

  if (useRejDate && rejDate && !rejReason && selectedItems.some(s => !String(s.rejectedReason || '').trim())) {
    document.getElementById('spoolBulkRejReason')?.focus();
    return toast('Informe o motivo da reprovação (há spools selecionados sem motivo cadastrado).', true);
  }
  if (useReturnDate && returnDate && !returnReason && selectedItems.some(s => !String(s.returnedReason || '').trim())) {
    document.getElementById('spoolBulkReturnReason')?.focus();
    return toast('Informe o motivo da devolução (há spools selecionados sem motivo cadastrado).', true);
  }
  if (useResp && !resp) {
    document.getElementById('spoolBulkResp')?.focus();
    return toast('Informe o nome do responsável ou desmarque a opção.', true);
  }

  const summary = [];
  if (useRecDate) summary.push(`Recebimento: ${recDate ? formatSpoolDateDisplay(recDate) + (recTime ? ` às ${recTime}` : '') : 'Limpar'}`);
  if (useInstDate) summary.push(`Instalação: ${instDate ? formatSpoolDateDisplay(instDate) + (instTime ? ` às ${instTime}` : '') : 'Limpar'}`);
  if (useRejDate) summary.push(`Reprovação: ${rejDate ? formatSpoolDateDisplay(rejDate) + (rejTime ? ` às ${rejTime}` : '') + (rejReason ? ` (${rejReason})` : '') : 'Limpar'}`);
  if (useReturnDate) summary.push(`Devolução: ${returnDate ? formatSpoolDateDisplay(returnDate) + (returnTime ? ` às ${returnTime}` : '') + (returnReason ? ` (${returnReason})` : '') : 'Limpar'}`);
  if (useResp) summary.push(`Responsável: ${resp}`);

  if (!confirm(`Aplicar estas alterações de data em ${ids.length} spool(s)?\n\n${summary.join('\n')}`)) return;

  const defaultUser = (window.currentUser?.name) || 'Operador';

  spoolDb = spoolDb.map(spool => {
    if (!idSet.has(spool.id)) return spool;
    const next = { ...spool };

    if (useRecDate) {
      if (recDate) {
        const effTime = recTime || formatSpoolTime(spool.receivedAt) || '';
        next.receivedDate = recDate;
        next.receivedAt = buildIsoFromLocalDateAndTime(recDate, effTime);
        next.receivedBy = (useResp && resp) ? resp : (spool.receivedBy || defaultUser);
      } else {
        next.receivedDate = '';
        next.receivedAt = '';
        next.receivedBy = '';
      }
    }

    if (useInstDate) {
      if (instDate) {
        const effTime = instTime || formatSpoolTime(spool.installedAt) || '';
        next.installedDate = instDate;
        next.installedAt = buildIsoFromLocalDateAndTime(instDate, effTime);
        next.installedBy = (useResp && resp) ? resp : (spool.installedBy || defaultUser);
        next.rejectedDate = '';
        next.rejectedAt = '';
        next.rejectedBy = '';
        next.rejectedReason = '';
        next.returnedDate = '';
        next.returnedAt = '';
        next.returnedBy = '';
        next.returnedReason = '';
        if (!next.receivedDate) {
          next.receivedDate = instDate;
          next.receivedAt = next.installedAt;
          next.receivedBy = next.installedBy;
        }
      } else {
        next.installedDate = '';
        next.installedAt = '';
        next.installedBy = '';
      }
    }

    if (useRejDate) {
      if (rejDate) {
        const effTime = rejTime || formatSpoolTime(spool.rejectedAt) || '';
        next.rejectedDate = rejDate;
        next.rejectedAt = buildIsoFromLocalDateAndTime(rejDate, effTime);
        next.rejectedBy = (useResp && resp) ? resp : (spool.rejectedBy || defaultUser);
        if (rejReason) next.rejectedReason = rejReason;
        next.installedDate = '';
        next.installedAt = '';
        next.installedBy = '';
        next.returnedDate = '';
        next.returnedAt = '';
        next.returnedBy = '';
        next.returnedReason = '';
      } else {
        next.rejectedDate = '';
        next.rejectedAt = '';
        next.rejectedBy = '';
        next.rejectedReason = '';
      }
    }

    if (useReturnDate) {
      if (returnDate) {
        const effTime = returnTime || formatSpoolTime(spool.returnedAt) || '';
        next.returnedDate = returnDate;
        next.returnedAt = buildIsoFromLocalDateAndTime(returnDate, effTime);
        next.returnedBy = (useResp && resp) ? resp : (spool.returnedBy || defaultUser);
        if (returnReason) next.returnedReason = returnReason;
        next.installedDate = '';
        next.installedAt = '';
        next.installedBy = '';
      } else {
        next.returnedDate = '';
        next.returnedAt = '';
        next.returnedBy = '';
        next.returnedReason = '';
      }
    }

    if (useResp && resp) {
      if (next.receivedDate) next.receivedBy = resp;
      if (next.installedDate) next.installedBy = resp;
      if (next.rejectedDate) next.rejectedBy = resp;
      if (next.returnedDate) next.returnedBy = resp;
    }

    if (next.returnedDate) {
      next.status = 'returned';
      next.installedDate = '';
      next.installedAt = '';
      next.installedBy = '';
    } else if (next.rejectedDate) {
      next.status = 'rejected';
      next.installedDate = '';
      next.installedAt = '';
      next.installedBy = '';
    } else if (next.installedDate) {
      next.status = 'installed';
      if (!next.receivedDate) {
        next.receivedDate = next.installedDate;
        next.receivedAt = next.installedAt;
        next.receivedBy = next.installedBy || defaultUser;
      }
    } else if (next.receivedDate) {
      next.status = 'received';
    } else {
      next.status = 'not-started';
    }

    return next;
  });

  spoolSaveAll(spoolDb);
  spoolSelectedIds.clear();
  spoolMultiSelectMode = false;
  closeModal();
  renderSpools();
  toast(`📅 Datas atualizadas em ${ids.length} spool(s) · ${summary.join(' · ')}`);
}

function spoolBulkDelete() {
  const ids = spoolGetSelectedIds({ visibleOnly: true });
  if (!ids.length) return toast('Selecione ao menos um spool para excluir.', true);

  const idSet = new Set(ids);
  spoolRequestProtectedDelete({
    title: 'Excluir os spools selecionados?',
    description: `Serão excluídos permanentemente ${ids.length} spool(s) selecionado(s). Um backup local de recuperação será criado antes da alteração.`,
    count: ids.length,
    itemLabel: ids.length === 1 ? 'spool' : 'spools',
    action: () => {
      spoolDb = spoolDb.filter(item => !idSet.has(item.id));
      spoolSelectedIds.clear();
      spoolMultiSelectMode = false;
      spoolSaveAll(spoolDb, { allowMassDelete: true, reason: 'exclusao-em-lote' });
      renderSpools();
      toast(`🗑️ ${ids.length} spool(s) excluído(s) com senha confirmada.`);
    }
  });
}

function spoolBulkReject() {
  const ids = spoolGetSelectedIds({ visibleOnly: true });
  if (!ids.length) return toast('Selecione ao menos um spool para reprovar.', true);

  modal(`
    <form onsubmit="spoolConfirmBulkReject(event)">
      ${modalHead('Reprovar Spools Selecionados em Lote', `${ids.length} spool(s) selecionado(s)`)}
      <div class="modal-body" style="display:grid; gap:14px; background:#ffffff; color:#0f172a;">
        <div style="background:#fef2f2; border:1.5px solid #f87171; border-radius:10px; padding:12px 14px;">
          <strong style="color:#991b1b; font-size:13px; display:block;">⛔ Bloqueio em Massa para Montagem</strong>
          <small style="color:#b91c1c; font-size:11.5px; font-weight:600;">Todos os ${ids.length} spools marcados serão sinalizados como REPROVADOS / QUARENTENA.</small>
        </div>
        <div>
          <label style="font-size:12px; font-weight:800; color:#0f172a; display:block; margin-bottom:4px;">
            MOTIVO DA REPROVAÇÃO DO LOTE *
          </label>
          <input type="text" id="spoolBulkRejectReason" required placeholder="Digite o motivo real da reprovação do lote..." value="" style="width:100%; padding:10px 12px; border-radius:8px; border:1.5px solid #cbd5e1; font-weight:700; font-size:13px; color:#0f172a;">
        </div>
      </div>
      <div class="modal-foot" style="background:#ffffff; border-top:1px solid #e2e8f0; display:flex; justify-content:space-between;">
        <button type="button" class="button button-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" class="button compact" style="background:#dc2626; color:#ffffff; font-weight:800; border:none; padding:8px 18px;">
          🔴 Reprovar ${ids.length} Spools
        </button>
      </div>
    </form>
  `, 'modal-medium');
}

function spoolConfirmBulkReject(event) {
  event.preventDefault();
  const ids = spoolGetSelectedIds({ visibleOnly: true });
  if (!ids.length) return;

  const reason = document.getElementById('spoolBulkRejectReason')?.value.trim() || 'Reprovação em lote';
  const today = getLocalDateStr();
  const now = new Date().toISOString();
  const user = (window.currentUser?.name) || 'Pedro Alves';
  const idSet = new Set(ids);

  spoolDb = spoolDb.map(s => {
    if (!idSet.has(s.id)) return s;
    return {
      ...s,
      status: 'rejected',
      rejectedDate: today,
      rejectedAt: now,
      rejectedBy: user,
      rejectedReason: reason,
      returnedDate: '',
      returnedAt: '',
      returnedBy: '',
      returnedReason: '',
      installedDate: '',
      installedAt: '',
      installedBy: ''
    };
  });

  spoolSaveAll(spoolDb);
  spoolSelectedIds.clear();
  spoolMultiSelectMode = false;
  closeModal();
  renderSpools();
  toast(`🔴 ${ids.length} spool(s) marcados como REPROVADOS (${reason})!`);
}

function spoolBulkReturn() {
  const ids = spoolGetSelectedIds({ visibleOnly: true });
  if (!ids.length) return toast('Selecione ao menos um spool para devolver.', true);
  modal(`
    <form onsubmit="spoolConfirmBulkReturn(event)">
      ${modalHead('Devolver Spools Selecionados', `${ids.length} spool(s) selecionado(s)`)}
      <div class="modal-body" style="display:grid;gap:14px;background:#fff;color:#0f172a;">
        <div style="background:#fff7ed;border:1.5px solid #fb923c;border-radius:10px;padding:12px 14px;"><strong style="color:#9a3412;">↩️ Registrar devolução em lote</strong><small style="display:block;color:#c2410c;margin-top:3px;">Os tubos serão identificados como devolvidos e fora da obra.</small></div>
        <label style="display:grid;gap:5px;"><span style="font-size:12px;font-weight:800;">MOTIVO / OBSERVAÇÃO DA DEVOLUÇÃO *</span><textarea id="spoolBulkReturnReason" required rows="3" placeholder="Digite o motivo real, sem preenchimento automático" style="padding:10px 12px;border-radius:8px;border:1.5px solid #fdba74;font-weight:700;resize:vertical;"></textarea></label>
      </div>
      <div class="modal-foot"><button type="button" class="button button-outline" onclick="closeModal()">Cancelar</button><button type="submit" class="button" style="background:#ea580c;color:#fff;font-weight:800;">↩️ Devolver ${ids.length} Spools</button></div>
    </form>
  `, 'modal-medium');
}

function spoolConfirmBulkReturn(event) {
  event.preventDefault();
  const ids = spoolGetSelectedIds({ visibleOnly: true });
  if (!ids.length) return;
  const idSet = new Set(ids);
  const reason = document.getElementById('spoolBulkReturnReason')?.value.trim();
  const date = getLocalDateStr();
  const now = new Date().toISOString();
  const user = window.currentUser?.name || 'Operador';
  spoolDb = spoolDb.map(item => idSet.has(item.id) ? {
    ...item,
    status: 'returned',
    returnedDate: date,
    returnedAt: now,
    returnedBy: user,
    returnedReason: reason,
    installedDate: '',
    installedAt: '',
    installedBy: ''
  } : item);
  spoolSaveAll(spoolDb);
  spoolSelectedIds.clear();
  spoolMultiSelectMode = false;
  closeModal();
  renderSpools();
  toast(`↩️ ${ids.length} spool(s) marcados como DEVOLVIDOS.`);
}

function spoolBulkSetStatus(newStatus) {
  const ids = spoolGetSelectedIds({ visibleOnly: true });
  if (!ids.length) return toast('Selecione ao menos um spool.', true);

  if (newStatus === 'rejected') {
    spoolBulkReject();
    return;
  }

  const idSet = new Set(ids);
  const now = new Date().toISOString();
  const dateStr = getLocalDateStr();
  const user = currentUser?.name || 'Operador';

  spoolDb = spoolDb.map(s => {
    if (!idSet.has(s.id)) return s;
    const updated = {
      ...s,
      status: newStatus,
      updatedAt: now,
      statusResetAt: newStatus === 'not-started' ? now : ''
    };
    if (newStatus === 'received') {
      updated.receivedAt = now;
      updated.receivedDate = dateStr;
      updated.receivedBy = user;
      updated.installedDate = '';
      updated.installedAt = '';
      updated.installedBy = '';
      updated.rejectedDate = '';
      updated.rejectedAt = '';
      updated.rejectedBy = '';
      updated.rejectedReason = '';
      updated.returnedDate = '';
      updated.returnedAt = '';
      updated.returnedBy = '';
      updated.returnedReason = '';
    } else if (newStatus === 'installed') {
      if (!updated.receivedDate) {
        updated.receivedDate = dateStr;
        updated.receivedAt = now;
        updated.receivedBy = user;
      }
      updated.installedAt = now;
      updated.installedDate = dateStr;
      updated.installedBy = user;
      updated.rejectedDate = '';
      updated.rejectedAt = '';
      updated.rejectedBy = '';
      updated.rejectedReason = '';
      updated.returnedDate = '';
      updated.returnedAt = '';
      updated.returnedBy = '';
      updated.returnedReason = '';
    } else if (newStatus === 'not-started') {
      updated.receivedDate = '';
      updated.receivedAt = '';
      updated.receivedBy = '';
      updated.installedDate = '';
      updated.installedAt = '';
      updated.installedBy = '';
      updated.rejectedDate = '';
      updated.rejectedAt = '';
      updated.rejectedBy = '';
      updated.rejectedReason = '';
      updated.returnedDate = '';
      updated.returnedAt = '';
      updated.returnedBy = '';
      updated.returnedReason = '';
    }
    return updated;
  });

  spoolSaveAll(spoolDb);
  spoolSelectedIds.clear();
  spoolMultiSelectMode = false;
  renderSpools();
  const label = newStatus === 'installed' ? 'instalados' : (newStatus === 'received' ? 'recebidos' : 'pendentes');
  toast(`✅ ${ids.length} spool(s) marcados como ${label}!`);
}

/* ==========================================================================
   MODAL 2: ESCREVER SPOOLS MANUALMENTE (SETORES PRESENTES NOS DADOS)
   ========================================================================== */

function spoolOpenManualEntryModal() {
  const availableSectors = spoolGetAvailableSectors(spoolDb);
  if (!availableSectors.length) {
    return toast('Importe uma planilha com a coluna Setor antes de cadastrar spools manualmente.', true);
  }
  const selectedSector = spoolActiveSector !== 'all' && availableSectors.some(sec => sec.id === spoolActiveSector)
    ? spoolActiveSector
    : availableSectors[0].id;
  const currentSector = spoolGetSectorMeta(selectedSector, spoolDb);
  const availableSubAreaOptions = spoolGetAvailableSubAreas(spoolDb);
  const activeSubAreaName = spoolActiveSubArea === 'all'
    ? ''
    : spoolSubAreaDisplayName(spoolActiveSubArea, spoolDb, selectedSector);
  const currentDh = (spoolActiveDh === 'ALL' ? 'DH 04' : spoolActiveDh);

  modal(`
    <form onsubmit="spoolSaveManualBatch(event)">
      ${modalHead('Escrever / Cadastrar Spools', `Setor: ${currentSector.name} · ${currentDh}`)}
      <div class="modal-body" style="display:grid; gap:16px; background:#ffffff; color:#0f172a;">
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
          <label>
            <span style="font-weight:800; font-size:12px; color:#0f172a; display:block; margin-bottom:4px;">SETOR *</span>
            <select name="sector" style="width:100%; padding:9px 12px; border-radius:8px; border:1.5px solid #cbd5e1; background:#ffffff; color:#0f172a; font-weight:700;">
              ${availableSectors.map(sec => `
                <option value="${esc(sec.id)}" ${sec.id === selectedSector ? 'selected' : ''}>${sec.icon} ${esc(sec.name)}</option>
              `).join('')}
            </select>
          </label>

          <label>
            <span style="font-weight:800; font-size:12px; color:#0f172a; display:block; margin-bottom:4px;">CLASSIFICAÇÃO *</span>
            <select name="type" style="width:100%; padding:9px 12px; border-radius:8px; border:1.5px solid #cbd5e1; background:#ffffff; color:#0f172a; font-weight:700;">
              <option value="straight">📏 Trecho Reto (Linha Mestra / Barramento)</option>
              <option value="branch">📐 Derivação (Ramais / Máquinas Fan Wall)</option>
            </select>
          </label>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:12px;">
          <label>
            <span style="font-weight:800; font-size:12px; color:#0f172a; display:block; margin-bottom:4px;">DATA HALL (DH) *</span>
            <select name="dh" style="width:100%; padding:9px 12px; border-radius:8px; border:1.5px solid #cbd5e1; background:#ffffff; color:#0f172a; font-weight:700;">
              ${Array.from({ length: 10 }, (_, i) => {
    const name = `DH ${String(i + 1).padStart(2, '0')}`;
    return `<option value="${name}" ${normalizeDh(name) === normalizeDh(currentDh) ? 'selected' : ''}>${name}</option>`;
  }).join('')}
            </select>
          </label>

          <label>
            <span style="font-weight:800; font-size:12px; color:#0f172a; display:block; margin-bottom:4px;">DIÂMETRO (Ex.: 8", 2.1/2", 10", 6")</span>
            <input name="diameter" placeholder="Ex.: 8\"" value="8\"" style="width:100%; padding:9px 12px; border-radius:8px; border:1.5px solid #cbd5e1; background:#ffffff; color:#0f172a; font-weight:700;">
          </label>

          <label>
            <span style="font-weight:800; font-size:12px; color:#166534; display:block; margin-bottom:4px;">COMPRIMENTO (m)</span>
            <input name="lengthMeters" inputmode="decimal" min="0" step="0.001" type="number" placeholder="Ex.: 5,418" style="width:100%; padding:9px 12px; border-radius:8px; border:1.5px solid #86efac; background:#f0fdf4; color:#0f172a; font-weight:800;">
          </label>
        </div>

        <label>
          <span style="font-weight:800; font-size:12px; color:#0f172a; display:block; margin-bottom:4px;">SUBÁREA / LOCAL ESPECÍFICO</span>
          <input name="subArea" list="spoolManualSubAreas" placeholder="Digite a subárea exatamente como consta na planilha" value="${esc(activeSubAreaName)}" style="width:100%; padding:9px 12px; border-radius:8px; border:1.5px solid #cbd5e1; background:#ffffff; color:#0f172a; font-weight:700;">
          <datalist id="spoolManualSubAreas">
            ${availableSubAreaOptions.map(subArea => `<option value="${esc(subArea.name)}"></option>`).join('')}
          </datalist>
        </label>

        <div style="background:#faf5ff; border:1.5px solid #d8b4fe; border-radius:10px; padding:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:10px;">
            <div>
              <strong style="font-size:12px; color:#6d28d9; display:block;">PARTE / SEQUÊNCIA DO SPOOL *</strong>
              <small style="color:#64748b; font-weight:600;">Permite cadastrar a mesma TAG como peças físicas diferentes.</small>
            </div>
            <span id="spoolManualPartPreview" class="spool-part-badge" style="font-size:13px; padding:5px 10px;">1 de 1</span>
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px;">
            <label>
              <span style="font-weight:800; font-size:11px; color:#475569; display:block; margin-bottom:4px;">NÚMERO DESTA PARTE</span>
              <input type="number" name="partCurrent" min="1" value="1" required oninput="spoolUpdateManualPartPreview(this.form)" style="width:100%; padding:9px 12px; border-radius:8px; border:1.5px solid #c4b5fd; background:#ffffff; color:#0f172a; font-weight:800;">
            </label>
            <label>
              <span style="font-weight:800; font-size:11px; color:#475569; display:block; margin-bottom:4px;">TOTAL DE PARTES</span>
              <input type="number" name="partTotal" min="1" value="1" required oninput="spoolUpdateManualPartPreview(this.form)" style="width:100%; padding:9px 12px; border-radius:8px; border:1.5px solid #c4b5fd; background:#ffffff; color:#0f172a; font-weight:800;">
            </label>
          </div>
          <small style="display:block; margin-top:7px; color:#6d28d9; font-weight:700;">Exemplos: peça única = 1 de 1 · primeira peça = 1 de 2 · segunda peça = 2 de 2.</small>
        </div>

        <label>
          <span style="font-weight:800; font-size:12px; color:#0f172a; display:block; margin-bottom:4px;">
            NÚMEROS DAS TAGS DOS SPOOLS *
          </span>
          <textarea name="tags" rows="3" required placeholder="Exemplo: 1601, 1603, 1605..." style="width:100%; padding:10px 12px; border-radius:8px; border:1.5px solid #cbd5e1; background:#ffffff; color:#0f172a; font-family:var(--font-mono, monospace); font-size:14px; font-weight:800;"></textarea>
          <small style="color:#64748b; font-weight:600; display:block; margin-top:4px;">A parte informada acima será aplicada às TAGs. Também é possível colar “1601 (1 de 2)” e “1601 (2 de 2)” para sequências diferentes no mesmo lote.</small>
        </label>

        <label>
          <span style="font-weight:800; font-size:12px; color:#0f172a; display:block; margin-bottom:4px;">OBSERVAÇÕES</span>
          <textarea name="notes" rows="3" placeholder="Ex.: peça recebida separada, referência do isométrico, restrição de montagem..." style="width:100%; padding:10px 12px; border-radius:8px; border:1.5px solid #cbd5e1; background:#ffffff; color:#0f172a; font-size:13px; font-weight:600; resize:vertical;"></textarea>
        </label>
      </div>

      <div class="modal-foot" style="background:#ffffff; border-top:1px solid #e2e8f0;">
        <button type="button" class="button button-outline" onclick="closeModal()">Cancelar</button>
        <button type="submit" class="button button-green">${icon('check')} Salvar Spools</button>
      </div>
    </form>
  `, 'modal-medium');
}

function spoolUpdateManualPartPreview(form) {
  if (!form) return;
  const current = Math.max(1, parseInt(form.elements.partCurrent?.value, 10) || 1);
  const total = Math.max(1, parseInt(form.elements.partTotal?.value, 10) || 1);
  const preview = document.getElementById('spoolManualPartPreview');
  if (preview) {
    preview.textContent = `${current} de ${total}`;
    preview.style.background = current <= total ? '#e0e7ff' : '#fee2e2';
    preview.style.color = current <= total ? '#3730a3' : '#b91c1c';
  }
}

function spoolSaveManualBatch(event) {
  event.preventDefault();
  const form = event.target;
  const sector = form.elements.sector.value;
  const sectorName = spoolGetSectorMeta(sector, spoolDb).name;
  const rawType = form.elements.type.value;
  const dh = normalizeDh(form.elements.dh.value.trim() || 'DH 04');
  const diameter = form.elements.diameter.value.trim() || (rawType === 'straight' ? '8"' : '2.1/2"');
  const forcedManualType = rawType !== 'valve' ? spoolResolveForcedTypeBySectorDiameter(sector, diameter) : '';
  const type = forcedManualType || rawType;
  const lengthMeters = spoolParseLengthMeters(form.elements.lengthMeters?.value);
  const subArea = (form.elements.subArea?.value || '').trim();
  const notes = (form.elements.notes?.value || '').trim();
  const partCurrent = Math.max(1, parseInt(form.elements.partCurrent?.value, 10) || 1);
  const partTotal = Math.max(1, parseInt(form.elements.partTotal?.value, 10) || 1);
  const rawTags = form.elements.tags.value;

  if (partCurrent > partTotal) {
    return toast(`A parte atual (${partCurrent}) não pode ser maior que o total de partes (${partTotal}).`, true);
  }

  const tags = rawTags.split(/[\n,;\t]+/).map(t => t.trim()).filter(Boolean);

  if (!tags.length) {
    return toast('Por favor, informe pelo menos uma tag.', true);
  }

  const parsedTags = tags.map(rawTag => {
    const match = rawTag.match(/^(.+?)\s*[\(\[\-]\s*(\d+\s*(?:de|\/)\s*\d+|parte\s*\d+|sub\s*\d+)\s*[\)\]]?$/i);
    return match
      ? { number: match[1].trim(), part: spoolNormalizePart(match[2]), explicitPart: true }
      : { number: rawTag, part: `${partCurrent} de ${partTotal}`, explicitPart: false };
  });

  const repeated = new Map();
  parsedTags.forEach(item => {
    if (!repeated.has(item.number)) repeated.set(item.number, []);
    repeated.get(item.number).push(item);
  });
  repeated.forEach(group => {
    const allUseCommonPart = group.length > 1 && group.every(item => !item.explicitPart);
    if (!allUseCommonPart) return;
    const resolvedTotal = Math.max(partTotal, partCurrent + group.length - 1);
    group.forEach((item, index) => {
      item.part = `${partCurrent + index} de ${resolvedTotal}`;
    });
  });

  let count = 0;
  let skipped = 0;
  parsedTags.forEach(({ number, part }) => {
    const newSpool = {
      number: String(number || '').trim(),
      part: spoolNormalizePart(part),
      subArea,
      dh,
      area: sector,
      sectorName,
      type,
      diameter,
      lengthMeters,
      status: 'not-started',
      installedDate: '',
      installedAt: '',
      installedBy: '',
      receivedDate: '',
      receivedAt: '',
      notes
    };
    const newSpoolKey = spoolRecordKey(newSpool);
    const existing = spoolDb.find(s => spoolRecordKey(s) === newSpoolKey);
    if (!existing) {
      newSpool.id = spoolBuildStableId(newSpool);
      spoolDb.push(newSpool);
      count++;
    } else {
      skipped++;
    }
  });

  if (!count) {
    return toast('Esta peça já está cadastrada neste local. O mesmo número de spool é permitido quando a parte/sequência ou o circuito forem diferentes.', true);
  }

  spoolSaveAll(spoolDb);
  closeModal();
  renderSpools();
  toast(`🎉 ${count} spool(s) cadastrado(s) com sucesso${skipped ? ` · ${skipped} duplicado(s) ignorado(s)` : ''}!`);
}

/* ==========================================================================
   RELATÓRIO EXECUTIVO EM PDF COM LOGOS HEATING COOLING & AFONSO FRANÇA
   ========================================================================== */

function spoolOpenReportPDF(scope = 'daily') {
  const targetDate = spoolSelectedDate || getLocalDateStr();
  const formattedDate = new Date(targetDate + 'T12:00:00').toLocaleDateString('pt-BR');
  const nowFormatted = new Date().toLocaleDateString('pt-BR') + ' às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  const sectorMeta = spoolGetSectorMeta(spoolActiveSector, spoolDb);
  const dhLabel = spoolActiveDh === 'ALL' ? 'Todos os Data Halls' : spoolActiveDh;

  let reportTitle = 'RELATÓRIO DIÁRIO DE MONTAGEM DE SPOOLS';
  let reportSubtitle = `Fechamento Diário de Instalação · ${sectorMeta.name} · ${dhLabel} · Data: ${formattedDate}`;
  let items = [];

  const dailyInstalled = spoolDb.filter(s => s.status === 'installed' && (s.installedDate === targetDate || (s.installedAt && formatSpoolLocalDate(s.installedAt) === targetDate)));
  const filteredList = spoolFilterList(spoolDb);

  if (scope === 'daily') {
    items = dailyInstalled;
    reportTitle = 'RELATÓRIO DIÁRIO DE MONTAGEM DE SPOOLS';
    reportSubtitle = `Apontamento Oficial de Tubos e Ramais Instalados · ${formattedDate}`;
  } else if (scope === 'filtered') {
    items = filteredList;
    reportTitle = 'RELATÓRIO EXECUTIVO DE SPOOLS · ITENS FILTRADOS';
    reportSubtitle = `Recorte Operacional: ${sectorMeta.name} · ${dhLabel} · Total: ${filteredList.length} itens`;
  } else {
    items = spoolDb;
    reportTitle = 'RELATÓRIO GERAL DE TUBULAÇÃO E SPOOLS';
    reportSubtitle = `Data Center Omnia (DC01) · Cadastro Consolidado da Obra (${spoolDb.length} itens)`;
  }

  const totalItems = items.length;
  const installedCount = items.filter(s => s.status === 'installed').length;
  const receivedCount = items.filter(s => s.status === 'received').length;
  const rejectedCount = items.filter(s => s.status === 'rejected').length;
  const returnedCount = items.filter(s => s.status === 'returned').length;
  const pendingCount = items.filter(s => s.status === 'not-started').length;
  const straightCount = items.filter(s => s.type === 'straight').length;
  const branchCount = items.filter(s => s.type === 'branch').length;
  const percInstalled = totalItems ? Math.round((installedCount / totalItems) * 100) : 0;
  const reportTotalLength = spoolSumLength(items);
  const reportInstalledLength = spoolSumLength(items.filter(s => s.status === 'installed'));
  const reportPendingLength = spoolSumLength(items.filter(s => s.status === 'not-started'));

  const tableRows = items.map(s => {
    const secName = spoolSectorDisplayName(s) || '—';
    const typeLabel = s.type === 'straight' ? '📏 Trecho Reto' : (s.type === 'branch' ? '📐 Derivação' : '📏 Tubo');

    let statusBadge = '<span style="display:inline-block; padding:2px 8px; border-radius:4px; font-weight:800; font-size:10px; background:#f1f5f9; color:#475569; border:1px solid #cbd5e1;">⚪ Pendente</span>';
    if (s.status === 'installed') {
      statusBadge = '<span style="display:inline-block; padding:2px 8px; border-radius:4px; font-weight:800; font-size:10px; background:#dcfce7; color:#15803d; border:1px solid #86efac;">🟢 Instalado</span>';
    } else if (s.status === 'received') {
      statusBadge = '<span style="display:inline-block; padding:2px 8px; border-radius:4px; font-weight:800; font-size:10px; background:#fef9c3; color:#a16207; border:1px solid #fde047;">🟡 Recebido</span>';
    } else if (s.status === 'rejected') {
      statusBadge = '<span style="display:inline-block; padding:2px 8px; border-radius:4px; font-weight:800; font-size:10px; background:#fee2e2; color:#b91c1c; border:1px solid #fca5a5;">🔴 Reprovado</span>';
    } else if (s.status === 'returned') {
      statusBadge = '<span style="display:inline-block;padding:2px 8px;border-radius:4px;font-weight:800;font-size:10px;background:#ffedd5;color:#9a3412;border:1px solid #fdba74;">↩️ Devolvido</span>';
    }

    let instInfo = s.installedDate ? `${formatSpoolDateDisplay(s.installedDate)}${s.installedAt ? ` às ${formatSpoolTime(s.installedAt)}` : ''}` : '—';
    let recInfo = s.receivedDate ? `${formatSpoolDateDisplay(s.receivedDate)}${s.receivedAt ? ` às ${formatSpoolTime(s.receivedAt)}` : ''}` : '—';

    if (s.status === 'rejected') {
      instInfo = '<span style="color:#b91c1c; font-weight:800;">⛔ BLOQUEADO P/ MONTAGEM</span>';
      if (s.rejectedDate) {
        recInfo = `<span style="color:#b91c1c; font-weight:800;">🔴 ${formatSpoolDateDisplay(s.rejectedDate)}</span>`;
      }
    } else if (s.status === 'returned') {
      instInfo = '<span style="color:#9a3412;font-weight:800;">↩️ DEVOLVIDO / FORA DA OBRA</span>';
      recInfo = s.returnedDate ? `<span style="color:#9a3412;font-weight:800;">↩️ ${formatSpoolDateDisplay(s.returnedDate)}</span>` : '—';
    }

    const obsContent = s.status === 'rejected' && s.rejectedReason
      ? `[REPROVADO: ${s.rejectedReason}] ${s.notes || ''}`
      : (s.status === 'returned' && s.returnedReason ? `[DEVOLVIDO: ${s.returnedReason}] ${s.notes || ''}` : (s.notes || ''));

    return `
      <tr style="${s.status === 'rejected' ? 'background:#fff8f8;' : (s.status === 'returned' ? 'background:#fff7ed;' : '')}">
        <td style="text-align:center; font-weight:800; color:#0f172a; padding:6px 8px; border:1px solid #cbd5e1;">${esc(spoolDisplayNumber(s))}</td>
        <td style="text-align:center; font-weight:700; padding:6px 8px; border:1px solid #cbd5e1;">${esc(normalizeDh(s.dh))}</td>
        <td style="padding:6px 8px; border:1px solid #cbd5e1;">${esc(secName)}${s.subArea ? `<small style="display:block; color:#92400e;">${esc(s.subArea)}</small>` : ''}</td>
        <td style="font-weight:700; padding:6px 8px; border:1px solid #cbd5e1;">${typeLabel}</td>
        <td style="text-align:center; font-weight:800; padding:6px 8px; border:1px solid #cbd5e1;">${esc(s.diameter || '—')}</td>
        <td style="text-align:center; font-weight:900; color:#166534; padding:6px 8px; border:1px solid #cbd5e1;">${formatSpoolMeters(spoolLengthMeters(s))}</td>
        <td style="text-align:center; padding:6px 8px; border:1px solid #cbd5e1;">${statusBadge}</td>
        <td style="text-align:center; font-size:10px; padding:6px 8px; border:1px solid #cbd5e1;">${recInfo}</td>
        <td style="text-align:center; font-size:10px; font-weight:700; color:${s.status === 'rejected' ? '#b91c1c' : (s.status === 'returned' ? '#9a3412' : '#15803d')}; padding:6px 8px; border:1px solid #cbd5e1;">${instInfo}</td>
        <td style="padding:6px 8px; border:1px solid #cbd5e1;">${esc(s.status === 'rejected' ? (s.rejectedBy || 'Fiscalização') : (s.status === 'returned' ? (s.returnedBy || 'Logística') : (s.installedBy || 'Equipe HVAC')))}</td>
        <td style="color:${s.status === 'rejected' ? '#b91c1c' : (s.status === 'returned' ? '#9a3412' : '#64748b')}; font-size:10px; padding:6px 8px; border:1px solid #cbd5e1; font-weight:${s.status === 'rejected' || s.status === 'returned' ? '700' : 'normal'};">${esc(obsContent)}</td>
      </tr>
    `;
  }).join('');

  const content = `
    <!-- CONTROLES DE ESCOPO (OCULTOS NA IMPRESSÃO) -->
    <div class="no-print" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:16px; padding:10px 14px; background:#f8fafc; border:1.5px solid #cbd5e1; border-radius:8px;">
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
        <span style="font-size:12px; font-weight:800; color:#334155;">VISUALIZAR ESCOPO:</span>
        <button type="button" class="button compact ${scope === 'daily' ? 'button-dark' : 'button-outline'}" onclick="spoolOpenReportPDF('daily')" style="font-size:11px; font-weight:800;">
          🟢 Fechamento do Dia (${dailyInstalled.length})
        </button>
        <button type="button" class="button compact ${scope === 'filtered' ? 'button-dark' : 'button-outline'}" onclick="spoolOpenReportPDF('filtered')" style="font-size:11px; font-weight:800;">
          🔍 Filtros da Tela (${filteredList.length})
        </button>
        <button type="button" class="button compact ${scope === 'all' ? 'button-dark' : 'button-outline'}" onclick="spoolOpenReportPDF('all')" style="font-size:11px; font-weight:800;">
          🌐 Toda a Obra (${spoolDb.length})
        </button>
      </div>
      <div style="font-size:11px; color:#64748b; font-weight:600;">
        💡 Clique no botão <strong>Imprimir / Salvar em PDF</strong> para salvar seu arquivo timbrado oficial.
      </div>
    </div>

    <!-- DOCUMENTO OFICIAL TIMBRADO (ESTILO FOLHA A4 PAISAGEM) -->
    <article class="report-document" style="padding:24px 28px; background:#ffffff; color:#0f172a; min-width:980px; box-shadow:0 4px 18px rgba(0,0,0,0.06); border-radius:8px;">
      
      <!-- CABEÇALHO COM AS DUAS LOGOS OFICIAIS -->
      <header class="report-document-head" style="display:grid; grid-template-columns:auto 1fr auto; align-items:center; gap:20px; border-bottom:2.5px solid #0f172a; padding-bottom:14px; margin-bottom:16px;">
        <div class="report-logos" style="display:flex; align-items:center; gap:14px;">
          <img src="assets/heating-cooling-logo.jpg" alt="Heating Cooling" style="height:48px; max-width:145px; object-fit:contain;">
          <div style="height:36px; width:1.5px; background:#cbd5e1;"></div>
          <img src="assets/afonso-franca-logo.png" alt="Afonso França Engenharia" style="height:44px; max-width:145px; object-fit:contain;">
        </div>

        <div style="text-align:center;">
          <small style="color:#0284c7; font-weight:800; letter-spacing:1px; text-transform:uppercase; font-size:10px; display:block;">
            HEATING COOLING TECNOLOGIA & AFONSO FRANÇA ENGENHARIA
          </small>
          <h1 style="margin:4px 0 0; font-size:18px; font-weight:900; color:#0f172a; letter-spacing:-0.3px;">
            ${reportTitle}
          </h1>
          <p style="margin:4px 0 0; font-size:11px; color:#475569; font-weight:600;">
            ${reportSubtitle}
          </p>
        </div>

        <aside style="text-align:right; font-size:10px; color:#475569; display:grid; gap:3px; padding-left:14px; border-left:1px solid #cbd5e1;">
          <strong style="color:#0f172a; font-size:11px;">DATA CENTER OMNIA</strong>
          <span>Edificação: DC01</span>
          <span>Emissão: ${nowFormatted}</span>
        </aside>
      </header>

      <!-- QUADRO RESUMO EXECUTIVO (KPIS) -->
      <div class="report-summary" style="display:grid; grid-template-columns:repeat(7, 1fr); margin-bottom:16px; border:1px solid #cbd5e1; border-radius:8px; overflow:hidden; background:#f8fafc;">
        <span style="padding:10px 14px; border-right:1px solid #e2e8f0; display:grid; gap:2px;">
          <b style="font-size:18px; color:#0f172a; font-weight:900;">${totalItems}</b>
          <small style="font-size:10px; font-weight:800; color:#64748b; text-transform:uppercase;">Total · ${formatSpoolMeters(reportTotalLength, '0 m')}</small>
        </span>
        <span style="padding:10px 14px; border-right:1px solid #e2e8f0; display:grid; gap:2px; background:#f0fdf4;">
          <b style="font-size:18px; color:#15803d; font-weight:900;">${installedCount}</b>
          <small style="font-size:10px; font-weight:800; color:#15803d; text-transform:uppercase;">Instalados (${percInstalled}%) · ${formatSpoolMeters(reportInstalledLength, '0 m')}</small>
        </span>
        <span style="padding:10px 14px; border-right:1px solid #e2e8f0; display:grid; gap:2px; background:#fefce8;">
          <b style="font-size:18px; color:#a16207; font-weight:900;">${receivedCount}</b>
          <small style="font-size:10px; font-weight:800; color:#a16207; text-transform:uppercase;">Recebidos</small>
        </span>
        <span style="padding:10px 14px; border-right:1px solid #e2e8f0; display:grid; gap:2px; background:#fef2f2;">
          <b style="font-size:18px; color:#b91c1c; font-weight:900;">${rejectedCount}</b>
          <small style="font-size:10px; font-weight:800; color:#b91c1c; text-transform:uppercase;">Reprovados</small>
        </span>
        <span style="padding:10px 14px;border-right:1px solid #e2e8f0;display:grid;gap:2px;background:#fff7ed;">
          <b style="font-size:18px;color:#ea580c;font-weight:900;">${returnedCount}</b>
          <small style="font-size:10px;font-weight:800;color:#9a3412;text-transform:uppercase;">Devolvidos</small>
        </span>
        <span style="padding:10px 14px; border-right:1px solid #e2e8f0; display:grid; gap:2px;">
          <b style="font-size:18px; color:#64748b; font-weight:900;">${pendingCount}</b>
          <small style="font-size:10px; font-weight:800; color:#64748b; text-transform:uppercase;">Pendentes · ${formatSpoolMeters(reportPendingLength, '0 m')}</small>
        </span>
        <span style="padding:10px 14px; display:grid; gap:2px;">
          <b style="font-size:18px; color:#0284c7; font-weight:900;">${straightCount}R / ${branchCount}D</b>
          <small style="font-size:10px; font-weight:800; color:#0284c7; text-transform:uppercase;">Retos / Ramais</small>
        </span>
      </div>

      <!-- TABELA DETALHADA DE SPOOLS -->
      <section class="report-section">
        <h2 style="font-size:13px; font-weight:800; margin-bottom:8px; color:#0f172a; border-left:3px solid #0284c7; padding-left:8px;">
          Relação de Spools (${items.length} itens)
        </h2>
        
        ${items.length === 0 ? `
          <div class="report-empty" style="padding:28px; text-align:center; color:#64748b; border:1px dashed #cbd5e1; border-radius:8px;">
            Nenhum spool encontrado para o critério selecionado (${scope === 'daily' ? `Nenhum spool instalado em ${formattedDate}` : 'Sem itens'}).
          </div>
        ` : `
          <table class="report-table" style="width:100%; font-size:10.5px; border-collapse:collapse;">
            <thead>
              <tr style="background:#0f172a; color:#ffffff;">
                <th style="padding:7px 8px; text-align:center; border:1px solid #475569;">TAG / SPOOL</th>
                <th style="padding:7px 8px; text-align:center; border:1px solid #475569;">DATA HALL</th>
                <th style="padding:7px 8px; border:1px solid #475569;">SETOR</th>
                <th style="padding:7px 8px; border:1px solid #475569;">CLASSIFICAÇÃO</th>
                <th style="padding:7px 8px; text-align:center; border:1px solid #475569;">DIÂM.</th>
                <th style="padding:7px 8px; text-align:center; border:1px solid #475569;">COMPR. (m)</th>
                <th style="padding:7px 8px; text-align:center; border:1px solid #475569;">STATUS</th>
                <th style="padding:7px 8px; text-align:center; border:1px solid #475569;">RECEBIMENTO</th>
                <th style="padding:7px 8px; text-align:center; border:1px solid #475569;">INSTALAÇÃO</th>
                <th style="padding:7px 8px; border:1px solid #475569;">RESPONSÁVEL</th>
                <th style="padding:7px 8px; border:1px solid #475569;">OBSERVAÇÕES</th>
              </tr>
            </thead>
            <tbody>
              ${tableRows}
            </tbody>
          </table>
        `}
      </section>

      <!-- CAMPO DE ASSINATURAS PARA ACEITE -->
      <div style="margin-top:36px; padding-top:20px; border-top:1px solid #cbd5e1; display:grid; grid-template-columns:1fr 1fr; gap:48px; page-break-inside:avoid;">
        <div style="text-align:center;">
          <div style="border-bottom:1.5px solid #0f172a; height:32px; margin-bottom:8px;"></div>
          <strong style="font-size:12px; color:#0f172a; display:block;">HEATING COOLING TECNOLOGIA</strong>
          <span style="font-size:10px; color:#64748b; font-weight:600;">Encarregado / Responsável de Montagem HVAC</span>
        </div>
        <div style="text-align:center;">
          <div style="border-bottom:1.5px solid #0f172a; height:32px; margin-bottom:8px;"></div>
          <strong style="font-size:12px; color:#0f172a; display:block;">AFONSO FRANÇA ENGENHARIA</strong>
          <span style="font-size:10px; color:#64748b; font-weight:600;">Fiscalização de Campo / Aceite da Obra</span>
        </div>
      </div>

      <!-- RODAPÉ DO DOCUMENTO -->
      <footer class="report-footer" style="margin-top:24px; padding-top:8px; border-top:1px solid #e2e8f0; display:flex; justify-content:space-between; font-size:9px; color:#94a3b8;">
        <span>Heating Cooling Tecnologia & Afonso França Engenharia · Data Center Omnia (DC01)</span>
        <span>Documento Técnico Emitido em ${nowFormatted}</span>
      </footer>

    </article>
  `;

  modal(`
    <div style="padding:0;">
      <div class="modal-head" style="padding:14px 20px; background:#0f172a; color:#ffffff; display:flex; justify-content:space-between; align-items:center;">
        <div>
          <h3 style="margin:0; font-size:15px; font-weight:900; color:#ffffff; display:flex; align-items:center; gap:8px;">
            📄 Relatório Executivo em PDF · Heating Cooling & Afonso França
          </h3>
          <p style="margin:2px 0 0; font-size:11px; color:#94a3b8;">
            Documento formatado com as logos oficiais. Clique em "Imprimir / Salvar em PDF" para extrair.
          </p>
        </div>
        <div style="display:flex; gap:8px;">
          <button type="button" class="button button-green" onclick="window.print()" style="font-weight:800; font-size:12px; padding:8px 16px;">
            🖨️ Imprimir / Salvar em PDF
          </button>
          <button type="button" class="button button-outline" onclick="closeModal()" style="color:#ffffff; border-color:#475569; font-size:12px; padding:8px 14px;">
            ✕ Fechar
          </button>
        </div>
      </div>

      <div class="modal-body report-preview" style="padding:20px; background:#e2e8f0; max-height:calc(85vh - 70px); overflow:auto;">
        ${content}
      </div>

      <div class="modal-foot" style="padding:12px 20px; background:#ffffff; border-top:1px solid #cbd5e1; display:flex; justify-content:space-between; align-items:center;">
        <span style="font-size:11px; color:#64748b; font-weight:600;">
          Dica: Na janela de impressão do navegador, selecione <strong>"Salvar como PDF"</strong> com layout em formato <strong>Paisagem (Landscape)</strong>.
        </span>
        <div style="display:flex; gap:8px;">
          <button type="button" class="button button-outline" onclick="closeModal()">Fechar</button>
          <button type="button" class="button button-green" onclick="window.print()" style="font-weight:800;">
            🖨️ Imprimir / Salvar em PDF
          </button>
        </div>
      </div>
    </div>
  `, 'modal-paper');

  const backdrop = document.querySelector('.modal-backdrop');
  if (backdrop) {
    backdrop.classList.add('print-area', 'report-print-area');
  }
}

/* ==========================================================================
   FECHAMENTO DO DIA & WHATSAPP
   ========================================================================== */

function spoolCopyFilteredReport(customList = null) {
  const list = customList || spoolFilterList(spoolDb);
  if (!list.length) {
    return toast('Nenhum spool encontrado com os filtros atuais para copiar.', true);
  }

  const targetDate = spoolSelectedDate || getLocalDateStr();
  const dateFormatted = new Date(targetDate + 'T12:00:00').toLocaleDateString('pt-BR');
  const sectorMeta = spoolGetSectorMeta(spoolActiveSector, spoolDb);
  const reportSectors = [...new Set(list.map(s => spoolGetSectorMeta(s.area, spoolDb).name).filter(Boolean))];
  const reportSectorLabel = reportSectors.length ? reportSectors.join(', ') : sectorMeta.name;
  const itemSectorLabel = (spool) => {
    const name = spoolGetSectorMeta(spool.area, spoolDb).name;
    return name ? ` · Setor: ${name}` : '';
  };
  const itemLengthLabel = spool => spoolLengthMeters(spool) === null ? '' : ` · ${formatSpoolMeters(spoolLengthMeters(spool))}`;

  // Contexto dos filtros ativos
  const filterDesc = [];
  for (const [label, value] of spoolMultiFilterSummaryParts()) filterDesc.push(`${label}: *${value}*`);
  if (spoolActiveSector !== 'all') filterDesc.push(`Setor: *${sectorMeta.name}*`);
  if (spoolActiveSubArea !== 'all') {
    filterDesc.push(`Subárea: *${spoolSubAreaDisplayName(spoolActiveSubArea, spoolDb, spoolActiveSector)}*`);
  }
  if (spoolActiveDh !== 'ALL') filterDesc.push(`DH: *${spoolActiveDh}*`);
  if (spoolDateFilterMode !== 'all') {
    const modeMap = {
      'activity': `Atividade no Dia (${dateFormatted})`,
      'installed': `Instalados no Dia (${dateFormatted})`,
      'received': `Recebidos no Dia (${dateFormatted})`,
      'rejected': `Reprovados no Dia (${dateFormatted})`,
      'returned': `Devolvidos no Dia (${dateFormatted})`
    };
    filterDesc.push(`Data: *${modeMap[spoolDateFilterMode] || dateFormatted}*`);
  }
  if (spoolHasStatusFilter()) {
    const statusMap = {
      'not-started': 'Pendente',
      'pending': 'Pendente',
      'received': 'Recebido',
      'installed': 'Instalado',
      'rejected': '🔴 Reprovado / Quarentena',
      'returned': '↩️ Devolvido'
    };
    filterDesc.push(`Status: *${spoolStatusFilter.map(status => statusMap[status] || status).join(', ')}*`);
  }
  if (spoolTypeFilter !== 'all') {
    filterDesc.push(`Tipo: *${spoolTypeFilter === 'straight' ? 'Trecho Reto' : (spoolTypeFilter === 'valve' ? 'Válvula' : 'Derivação')}*`);
  }
  if (spoolDiameterFilter !== 'all') filterDesc.push(`Diâmetro: *${spoolDiameterFilter}*`);
  if (spoolSearchTerm) filterDesc.push(`Busca: *"${spoolSearchTerm}"*`);

  const installed = list.filter(s => s.status === 'installed');
  const received = list.filter(s => s.status === 'received');
  const rejected = list.filter(s => s.status === 'rejected');
  const returned = list.filter(s => s.status === 'returned');
  const reportScope = customList || spoolDb.filter(s => {
    if (spoolActiveSector !== 'all' && s.area !== spoolActiveSector) return false;
    if (spoolActiveSubArea !== 'all' && spoolCanonicalSubArea(s.subArea, s.area) !== spoolCanonicalSubArea(spoolActiveSubArea, spoolActiveSector)) return false;
    if (spoolActiveDh !== 'ALL' && normalizeDh(s.dh) !== normalizeDh(spoolActiveDh)) return false;
    if (spoolMultiFilters.dh.length && !spoolMultiFilters.dh.some(dh => normalizeDh(s.dh) === normalizeDh(dh))) return false;
    if (spoolMultiFilters.sector.length && !spoolMultiFilters.sector.includes(s.area)) return false;
    if (spoolMultiFilters.subarea.length && !spoolMultiFilters.subarea.some(subarea => spoolCanonicalSubArea(s.subArea, s.area) === spoolCanonicalSubArea(subarea, s.area))) return false;
    if (spoolTypeFilter !== 'all' && s.type !== spoolTypeFilter) return false;
    if (spoolMultiFilters.type.length && !spoolMultiFilters.type.includes(s.type)) return false;
    if (spoolDiameterFilter !== 'all' && s.diameter !== spoolDiameterFilter) return false;
    if (spoolMultiFilters.diameter.length && !spoolMultiFilters.diameter.includes(s.diameter)) return false;
    if (!spoolMatchesSearchTerm(s)) return false;
    return true;
  });
  const receivedSummary = reportScope.filter(s => s.status === 'received');
  const pending = reportScope.filter(s => s.status === 'not-started');
  const showPendingTags = Boolean(customList)
    || spoolListFilter === 'pending'
    || spoolStatusFilter.includes('pending')
    || spoolStatusFilter.includes('not-started');

  const straight = list.filter(s => s.type === 'straight');
  const branches = list.filter(s => s.type === 'branch');
  const valves = list.filter(s => s.type === 'valve');

  let text = `🏗️ *RELATÓRIO DE SPOOLS (FILTRADOS)*\n`;
  text += `📍 *Data Center Omnia (DC01)*\n`;
  text += `🏭 *Setor(es):* ${reportSectorLabel}\n`;
  if (filterDesc.length > 0) {
    text += `🎯 *Filtros:* ${filterDesc.join(' · ')}\n`;
  } else {
    text += `🌐 *Escopo:* Visão Geral da Obra (${list.length} spools)\n`;
  }
  text += `📅 *Gerado em:* ${new Date().toLocaleDateString('pt-BR')} às ${getLocalTimeStr()}\n`;
  text += `━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
  text += `📊 *RESUMO DA SELEÇÃO:* ${list.length} spools\n`;
  text += `🟢 *Instalados:* ${installed.length} spools · ${formatSpoolMeters(spoolSumLength(installed), '0 m')}\n`;
  text += `🟡 *Recebidos:* ${receivedSummary.length} spools · ${formatSpoolMeters(spoolSumLength(receivedSummary), '0 m')}\n`;
  if (rejected.length > 0) {
    text += `🔴 *Reprovados / Quarentena:* ${rejected.length} spools · ${formatSpoolMeters(spoolSumLength(rejected), '0 m')}\n`;
  }
  if (returned.length > 0) text += `↩️ *Devolvidos:* ${returned.length} spools · ${formatSpoolMeters(spoolSumLength(returned), '0 m')}\n`;
  text += `⚪ *Pendentes:* ${pending.length} spools · ${formatSpoolMeters(spoolSumLength(pending), '0 m')}\n`;
  text += `📏 *Metragem total do recorte:* ${formatSpoolMeters(spoolSumLength(list), '0 m')}\n`;
  if (spoolKnownLengthCount(list) < list.length) text += `ℹ️ Metragem informada em ${spoolKnownLengthCount(list)} de ${list.length} spools.\n`;
  if (straight.length || branches.length || valves.length) {
    text += `📏 Retos: ${straight.length} · 📐 Derivações: ${branches.length}${valves.length ? ` · 🔘 Válvulas: ${valves.length}` : ''}\n`;
  }
  text += `━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;

  if (list.length <= 100) {
    if (installed.length > 0) {
      text += `\n🟢 *INSTALADOS (${installed.length}):*\n`;
      text += installed.map(s => {
        const dia = s.diameter ? ` (${s.diameter})` : '';
        const dh = s.dh ? ` · ${s.dh}` : '';
        const dt = s.installedDate ? ` — ${formatSpoolDateShort(s.installedDate)}${s.installedAt ? ` às ${formatSpoolTime(s.installedAt)}` : ''}` : '';
        return `• Tubo ${spoolDisplayNumber(s)}${dia}${itemLengthLabel(s)}${dh}${itemSectorLabel(s)}${dt}`;
      }).join('\n') + `\n`;
    }

    if (received.length > 0) {
      text += `\n🟡 *RECEBIDOS (${received.length}):*\n`;
      text += received.map(s => {
        const dia = s.diameter ? ` (${s.diameter})` : '';
        const dh = s.dh ? ` · ${s.dh}` : '';
        const dt = s.receivedDate ? ` — ${formatSpoolDateShort(s.receivedDate)}${s.receivedAt ? ` às ${formatSpoolTime(s.receivedAt)}` : ''}` : '';
        return `• Spool ${spoolDisplayNumber(s)}${dia}${itemLengthLabel(s)}${dh}${itemSectorLabel(s)}${dt}`;
      }).join('\n') + `\n`;
    }

    if (rejected.length > 0) {
      text += `\n🔴 *REPROVADOS / QUARENTENA (${rejected.length}):*\n`;
      text += rejected.map(s => {
        const dia = s.diameter ? ` (${s.diameter})` : '';
        const dh = s.dh ? ` · ${s.dh}` : '';
        const rsn = s.rejectedReason ? ` [Motivo: ${s.rejectedReason}]` : '';
        const dt = s.rejectedDate ? ` — ${formatSpoolDateShort(s.rejectedDate)}${s.rejectedAt ? ` às ${formatSpoolTime(s.rejectedAt)}` : ''}` : '';
        return `• Spool ${spoolDisplayNumber(s)}${dia}${itemLengthLabel(s)}${dh}${itemSectorLabel(s)}${rsn}${dt}`;
      }).join('\n') + `\n`;
    }

    if (returned.length > 0) {
      text += `\n↩️ *DEVOLVIDOS (${returned.length}):*\n`;
      text += returned.map(s => {
        const dia = s.diameter ? ` (${s.diameter})` : '';
        const dh = s.dh ? ` · ${s.dh}` : '';
        const reason = s.returnedReason ? ` [Motivo: ${s.returnedReason}]` : '';
        const date = s.returnedDate ? ` — ${formatSpoolDateShort(s.returnedDate)}${s.returnedAt ? ` às ${formatSpoolTime(s.returnedAt)}` : ''}` : '';
        return `• Spool ${spoolDisplayNumber(s)}${dia}${itemLengthLabel(s)}${dh}${itemSectorLabel(s)}${reason}${date}`;
      }).join('\n') + `\n`;
    }

    if (showPendingTags && pending.length > 0) {
      text += `\n⚪ *PENDENTES (${pending.length}):*\n`;
      text += pending.map(s => {
        const dia = s.diameter ? ` (${s.diameter})` : '';
        const dh = s.dh ? ` · ${s.dh}` : '';
        return `• Spool ${spoolDisplayNumber(s)}${dia}${itemLengthLabel(s)}${dh}${itemSectorLabel(s)}`;
      }).join('\n') + `\n`;
    }
  } else {
    text += `\n📋 *PRIMEIRAS 60 TAGS (de ${list.length} itens):*\n`;
    const sample = list.slice(0, 60);
    text += sample.map(s => `• ${spoolDisplayNumber(s)} (${s.dh || 'DH'} · ${spoolGetSectorMeta(s.area, spoolDb).name} · ${formatSpoolMeters(spoolLengthMeters(s))} · ${s.status === 'installed' ? '🟢' : (s.status === 'received' ? '🟡' : (s.status === 'rejected' ? '🔴' : (s.status === 'returned' ? '↩️' : '⚪')))})`).join('\n');
    text += `\n\n_(+ ${list.length - 60} spools não detalhados na mensagem. Baixe a planilha Excel para a relação completa.)_\n`;
  }

  text += `━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
  text += `_Heating Cooling & Afonso França Engenharia_`;

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      toast(`📋 Lista filtrada (${list.length} spools) copiada para o WhatsApp!`);
    }).catch(() => spoolPromptFallbackCopy(text, `Lista Filtrada (${list.length} spools)`));
  } else {
    spoolPromptFallbackCopy(text, `Lista Filtrada (${list.length} spools)`);
  }
}

function spoolCopyDailyReport(dateStr = '') {
  const targetDate = dateStr || spoolSelectedDate || getLocalDateStr();
  const sectorSpools = spoolDb.filter(s =>
    (spoolActiveSector === 'all' || s.area === spoolActiveSector) &&
    (spoolActiveSubArea === 'all' || spoolCanonicalSubArea(s.subArea, s.area) === spoolCanonicalSubArea(spoolActiveSubArea, spoolActiveSector)) &&
    (spoolActiveDh === 'ALL' || normalizeDh(s.dh) === normalizeDh(spoolActiveDh))
  );
  const sectorMeta = spoolGetSectorMeta(spoolActiveSector, spoolDb);

  const installed = sectorSpools.filter(s => s.status === 'installed' && (s.installedDate === targetDate || (s.installedAt && formatSpoolLocalDate(s.installedAt) === targetDate)));
  const straight = installed.filter(s => s.type === 'straight');
  const branches = installed.filter(s => s.type === 'branch');
  const rejectedOnDay = sectorSpools.filter(s => s.status === 'rejected' && (s.rejectedDate === targetDate || (s.rejectedAt && formatSpoolLocalDate(s.rejectedAt) === targetDate)));
  const returnedOnDay = sectorSpools.filter(s => s.status === 'returned' && (s.returnedDate === targetDate || (s.returnedAt && formatSpoolLocalDate(s.returnedAt) === targetDate)));

  const allStraight = sectorSpools.filter(s => s.type === 'straight');
  const straightInstalledTotal = allStraight.filter(s => s.status === 'installed').length;
  const totalPending = sectorSpools.filter(s => s.status === 'not-started').length;
  const installedDayLength = spoolSumLength(installed);
  const installedAccumulatedLength = spoolSumLength(sectorSpools.filter(s => s.status === 'installed'));
  const pendingAccumulatedLength = spoolSumLength(sectorSpools.filter(s => s.status === 'not-started'));
  const remainingAccumulatedLength = spoolSumLength(sectorSpools.filter(s => s.status !== 'installed'));

  const dateFormatted = new Date(targetDate + 'T12:00:00').toLocaleDateString('pt-BR');

  let text = `🏗️ *FECHAMENTO DIÁRIO DE SPOOLS*\n`;
  text += `📍 *Data Center Omnia (DC01)* · *${sectorMeta.name}* · *${spoolActiveDh}*\n`;
  text += `📅 *Data:* ${dateFormatted}\n`;
  text += `━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
  text += `🟢 *TOTAL INSTALADO NO DIA:* ${installed.length} itens · ${formatSpoolMeters(installedDayLength, '0 m')}\n\n`;

  text += `📏 *TRECHOS RETOS:* ${straight.length} tubos\n`;
  text += `${straight.length ? straight.map(s => `• Tubo ${spoolDisplayNumber(s)} (${s.diameter || '8"'})${spoolLengthText(s, ' · ')}${s.installedAt ? ` — ${formatSpoolTime(s.installedAt)}` : ''}`).join('\n') : '• Nenhum trecho reto hoje'}\n\n`;

  text += `📐 *DERIVAÇÕES (Ramais):* ${branches.length} tubos\n`;
  text += `${branches.length ? branches.map(s => `• Spool ${spoolDisplayNumber(s)} (${s.diameter || '2.1/2"'})${spoolLengthText(s, ' · ')}${s.installedAt ? ` — ${formatSpoolTime(s.installedAt)}` : ''}`).join('\n') : '• Nenhuma derivação hoje'}\n`;

  if (rejectedOnDay.length > 0) {
    text += `\n🔴 *REPROVADOS NO DIA:* ${rejectedOnDay.length} tubos\n`;
    text += `${rejectedOnDay.map(s => `• Spool ${spoolDisplayNumber(s)} (${s.diameter || '8"'})${spoolLengthText(s, ' · ')}${s.rejectedReason ? ` [${s.rejectedReason}]` : ''}`).join('\n')}\n`;
  }
  if (returnedOnDay.length > 0) {
    text += `\n↩️ *DEVOLVIDOS NO DIA:* ${returnedOnDay.length} tubos\n`;
    text += `${returnedOnDay.map(s => `• Spool ${spoolDisplayNumber(s)} (${s.diameter || '8"'})${spoolLengthText(s, ' · ')}${s.returnedReason ? ` [${s.returnedReason}]` : ''}`).join('\n')}\n`;
  }

  text += `\n━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
  text += `📊 *STATUS ACUMULADO:*\n`;
  text += `• Linha Reta: ${straightInstalledTotal} de ${allStraight.length} concluídos (${allStraight.length ? Math.round((straightInstalledTotal / allStraight.length) * 100) : 0}%)\n`;
  text += `• Metragem instalada acumulada: ${formatSpoolMeters(installedAccumulatedLength, '0 m')}\n`;
  text += `• Pendentes: ${totalPending} itens · ${formatSpoolMeters(pendingAccumulatedLength, '0 m')}\n`;
  text += `• Restante total a instalar: ${formatSpoolMeters(remainingAccumulatedLength, '0 m')}\n`;
  text += `━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
  text += `_Heating Cooling & Afonso França Engenharia_`;

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      toast('📋 Relatório do dia copiado para o WhatsApp!');
    }).catch(() => spoolPromptFallbackCopy(text, 'Fechamento Diário de Spools'));
  } else {
    spoolPromptFallbackCopy(text, 'Fechamento Diário de Spools');
  }
}

function spoolCopyReceivedDailyReport(dateStr = '') {
  const targetDate = dateStr || spoolSelectedDate || getLocalDateStr();
  const sectorSpools = spoolDb.filter(s =>
    (spoolActiveSector === 'all' || s.area === spoolActiveSector) &&
    (spoolActiveSubArea === 'all' || spoolCanonicalSubArea(s.subArea, s.area) === spoolCanonicalSubArea(spoolActiveSubArea, spoolActiveSector)) &&
    (spoolActiveDh === 'ALL' || normalizeDh(s.dh) === normalizeDh(spoolActiveDh))
  );
  const sectorMeta = spoolGetSectorMeta(spoolActiveSector, spoolDb);

  const received = sectorSpools.filter(s => (s.status === 'received' || s.status === 'installed') && (s.receivedDate === targetDate || (s.receivedAt && formatSpoolLocalDate(s.receivedAt) === targetDate)));
  const straight = received.filter(s => s.type === 'straight');
  const branches = received.filter(s => s.type === 'branch');
  const valves = received.filter(s => s.type === 'valve');
  const receivedDayLength = spoolSumLength(received);

  const dateFormatted = new Date(targetDate + 'T12:00:00').toLocaleDateString('pt-BR');

  let text = `🏗️ *RECEBIMENTO DIÁRIO DE SPOOLS*\n`;
  text += `📍 *Data Center Omnia (DC01)* · *${sectorMeta.name}* · *${spoolActiveDh}*\n`;
  text += `📅 *Data de Descarga:* ${dateFormatted}\n`;
  text += `━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
  text += `🟡 *TOTAL RECEBIDO NO DIA:* ${received.length} peças · ${formatSpoolMeters(receivedDayLength, '0 m')}\n\n`;

  text += `📏 *TRECHOS RETOS RECEBIDOS:* ${straight.length} tubos\n`;
  text += `${straight.length ? straight.map(s => `• Tubo ${spoolDisplayNumber(s)} (${s.diameter || '8"'})${spoolLengthText(s, ' · ')}${s.receivedAt ? ` — ${formatSpoolTime(s.receivedAt)}` : ''}`).join('\n') : '• Nenhum trecho reto recebido hoje'}\n\n`;

  text += `📐 *DERIVAÇÕES (Ramais) RECEBIDAS:* ${branches.length} tubos\n`;
  text += `${branches.length ? branches.map(s => `• Spool ${spoolDisplayNumber(s)} (${s.diameter || '2.1/2"'})${spoolLengthText(s, ' · ')}${s.receivedAt ? ` — ${formatSpoolTime(s.receivedAt)}` : ''}`).join('\n') : '• Nenhuma derivação recebida hoje'}\n`;

  if (valves.length > 0) {
    text += `\n🔘 *VÁLVULAS RECEBIDAS:* ${valves.length}\n${valves.map(s => `• Válvula ${spoolDisplayNumber(s)}${spoolLengthText(s, ' · ')}`).join('\n')}\n`;
  }

  text += `━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
  text += `_Heating Cooling & Afonso França Engenharia_`;

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      toast('📋 Relatório de recebidos copiado para o WhatsApp!');
    }).catch(() => spoolPromptFallbackCopy(text, 'Recebimento Diário de Spools'));
  } else {
    spoolPromptFallbackCopy(text, 'Recebimento Diário de Spools');
  }
}

function spoolCopyTagsOnly(customList = null) {
  const list = customList || spoolFilterList(spoolDb);
  if (!list.length) return toast('Nenhum spool encontrado para copiar tags.', true);

  const tags = list.map(spoolDisplayNumber).filter(Boolean);
  const text = tags.join(', ');

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      toast(`🏷️ ${tags.length} tags copiadas!`);
    }).catch(() => spoolPromptFallbackCopy(text, `Tags (${tags.length})`));
  } else {
    spoolPromptFallbackCopy(text, `Tags (${tags.length})`);
  }
}

function spoolCopySelectedSpools() {
  const ids = spoolGetSelectedIds();
  if (!ids.length) return toast('Selecione ao menos um spool na tabela.', true);

  const idSet = new Set(ids);
  const selectedList = spoolDb.filter(s => idSet.has(s.id));
  spoolCopyFilteredReport(selectedList);
}

function spoolOpenCopyModal() {
  const filteredList = spoolFilterList(spoolDb);
  const targetDate = spoolSelectedDate || getLocalDateStr();
  const dateFormatted = new Date(targetDate + 'T12:00:00').toLocaleDateString('pt-BR');
  const installedToday = spoolDb.filter(s => s.status === 'installed' && (s.installedDate === targetDate || (s.installedAt && formatSpoolLocalDate(s.installedAt) === targetDate)));
  const receivedToday = spoolDb.filter(s => (s.status === 'received' || s.status === 'installed') && (s.receivedDate === targetDate || (s.receivedAt && formatSpoolLocalDate(s.receivedAt) === targetDate)));
  const selectedIds = spoolGetSelectedIds();

  modal(`
    <div style="padding:18px;">
      ${modalHead('Copiar Spools para WhatsApp / Clipboard', 'Escolha qual formato e seleção você deseja copiar')}

      <div class="modal-body" style="display:flex; flex-direction:column; gap:12px; margin-top:14px;">
        <!-- Opção 1: Copiar Spools Filtrados da Tela -->
        <div style="border:1.5px solid #10b981; background:#f0fdf4; border-radius:10px; padding:14px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
          <div>
            <strong style="color:#065f46; font-size:14px; display:block;">📋 Copiar Lista com Filtros Atuais (${filteredList.length} spools)</strong>
            <small style="color:#047857; font-size:12px;">Copia a relação completa dos spools atualmente visíveis na tela, com status, diâmetro e DH.</small>
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="button button-green compact" onclick="closeModal(); spoolCopyFilteredReport();" style="font-weight:800;">
              Copiar Detalhado
            </button>
            <button type="button" class="button button-outline compact" onclick="closeModal(); spoolCopyTagsOnly();" style="font-weight:700; color:#065f46; border-color:#86efac; background:#ffffff;" title="Copiar apenas os números das tags separados por vírgula">
              Apenas Tags
            </button>
          </div>
        </div>

        <!-- Opção 2: Fechamento Diário de Montagem (Instalados no Dia) -->
        <div style="border:1.5px solid #0284c7; background:#f0f9ff; border-radius:10px; padding:14px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
          <div>
            <strong style="color:#0369a1; font-size:14px; display:block;">🟢 Fechamento do Dia · Instalados (${installedToday.length} tubos)</strong>
            <small style="color:#0284c7; font-size:12px;">Relatório executivo de avanço físico em ${dateFormatted} por trecho reto e ramal.</small>
          </div>
          <button type="button" class="button compact" onclick="closeModal(); spoolCopyDailyReport('${targetDate}');" style="background:#0284c7; color:#ffffff; font-weight:800;">
            Copiar Fechamento
          </button>
        </div>

        <!-- Opção 3: Recebidos no Dia -->
        <div style="border:1.5px solid #ca8a04; background:#fefce8; border-radius:10px; padding:14px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
          <div>
            <strong style="color:#854d0e; font-size:14px; display:block;">🟡 Recebidos no Dia (${receivedToday.length} peças)</strong>
            <small style="color:#713f12; font-size:12px;">Lista de materiais descarregados e conferidos em ${dateFormatted}.</small>
          </div>
          <button type="button" class="button compact" onclick="closeModal(); spoolCopyReceivedDailyReport('${targetDate}');" style="background:#ca8a04; color:#ffffff; font-weight:800;">
            Copiar Recebidos
          </button>
        </div>

        <!-- Opção 4: Se houver spools selecionados via checkbox -->
        ${selectedIds.length > 0 ? `
          <div style="border:1.5px solid #8b5cf6; background:#f5f3ff; border-radius:10px; padding:14px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
            <div>
              <strong style="color:#6d28d9; font-size:14px; display:block;">☑️ Copiar Selecionados (${selectedIds.length} spools)</strong>
              <small style="color:#5b21b6; font-size:12px;">Apenas as peças marcadas com caixa de seleção na tabela.</small>
            </div>
            <button type="button" class="button compact" onclick="closeModal(); spoolCopySelectedSpools();" style="background:#7c3aed; color:#ffffff; font-weight:800;">
              Copiar Marcados
            </button>
          </div>
        ` : ''}
      </div>

      <div class="modal-foot" style="margin-top:16px;">
        <button type="button" class="button button-outline" onclick="closeModal()">Fechar</button>
      </div>
    </div>
  `, 'modal-medium');
}

function spoolPromptFallbackCopy(text, title = 'Relatório de Spools') {
  modal(`
    <div style="padding:18px;">
      ${modalHead(title, 'Copie o texto formatado abaixo para enviar no WhatsApp')}
      <div class="modal-body">
        <textarea readonly style="width:100%; height:260px; font-family:monospace; font-size:12px; padding:10px; border-radius:8px; border:1px solid #cbd5e1; background:#f8fafc;" onclick="this.select()">${esc(text)}</textarea>
      </div>
      <div class="modal-foot">
        <button class="button button-green" onclick="navigator.clipboard?.writeText(document.querySelector('textarea').value); toast('Copiado!'); closeModal();">Copiar</button>
        <button class="button button-outline" onclick="closeModal()">Fechar</button>
      </div>
    </div>
  `, 'modal-small');
}

/* ==========================================================================
   LIMPAR DADOS / ZERAR SETOR
   ========================================================================== */

function spoolClearSectorData(sectorId, dh) {
  const sectorName = sectorId === 'all' ? 'Todos os Setores' : (SPOOL_SECTORS[sectorId]?.name || sectorId);
  const items = spoolDb.filter(s => (sectorId === 'all' || s.area === sectorId) && (dh === 'ALL' || normalizeDh(s.dh) === normalizeDh(dh)));
  const count = items.length;

  if (!count) return toast('Não há spools cadastrados neste setor para limpar.', true);

  const ids = new Set(items.map(item => item.id));
  spoolRequestProtectedDelete({
    title: `Excluir todos os spools de ${sectorName}?`,
    description: `Serão excluídos ${count} spool(s) de ${sectorName} (${dh}). Um backup local de recuperação será criado antes da alteração.`,
    count,
    itemLabel: count === 1 ? 'spool' : 'spools',
    action: () => {
      spoolDb = spoolDb.filter(item => !ids.has(item.id));
      spoolSaveAll(spoolDb, { allowMassDelete: true, reason: `limpeza-${dh}-${sectorId}` });
      renderSpools();
      toast('🗑️ Spools excluídos com senha confirmada.');
    }
  });
}

function spoolTotalCount() {
  return spoolDb.length + spoolSupportDb.length;
}

function spoolOpenTrackingModal(spoolId) {
  const spool = spoolDb.find(s => s.id === spoolId || s.number === spoolId);
  if (!spool) return toast('Spool não encontrado.', true);

  const isInst = spool.status === 'installed';
  const isRec = spool.status === 'received';
  const isReturned = spool.status === 'returned';
  const sector = spoolGetSectorMeta(spool.area, [spool]);
  const todayStr = getLocalDateStr();

  modal(`
    <div style="padding:18px;">
      ${modalHead(`Spool ${esc(spool.number)} · Rastreabilidade de Datas`, `${sector.name} · ${spool.dh}`)}
      
      <div class="modal-body" style="padding:16px 0;">
        <!-- CABEÇALHO DO SPOOL -->
        <div style="background:#f8fafc; border:1.5px solid #cbd5e1; border-radius:10px; padding:12px 16px; margin-bottom:16px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
          <div>
            <span style="font-size:24px; font-weight:900; font-family:monospace; color:#0f172a; display:block;">
              ${esc(spool.number)}
            </span>
            <span style="font-size:12px; color:#475569; font-weight:700;">
              ${spool.type === 'straight' ? '📏 Trecho Reto' : (spool.type === 'branch' ? '📐 Derivação' : '🔘 Válvula')} · Ø ${esc(spool.diameter || '—')} · ${formatSpoolMeters(spoolLengthMeters(spool))} · ${esc(spool.dh)}
            </span>
          </div>
          <div>
            ${isInst
      ? '<span class="spool-status done" style="font-size:13px; font-weight:900; padding:6px 14px;"><i></i>🟢 INSTALADO</span>'
      : (isRec
        ? '<span class="spool-status in-progress" style="font-size:13px; font-weight:900; padding:6px 14px;"><i></i>🟡 RECEBIDO</span>'
        : (spool.status === 'rejected'
          ? '<span class="spool-status rejected" style="font-size:13px; font-weight:900; padding:6px 14px; background:#fee2e2; color:#b91c1c; border-color:#fca5a5;"><i></i>🔴 REPROVADO / QUARENTENA</span>'
          : (isReturned
            ? '<span class="spool-status" style="font-size:13px;font-weight:900;padding:6px 14px;background:#ffedd5;color:#9a3412;border-color:#fdba74;"><i></i>↩️ DEVOLVIDO</span>'
            : '<span class="spool-status" style="font-size:13px; font-weight:900; padding:6px 14px;"><i></i>⚪ PENDENTE</span>')))}
          </div>
        </div>

        <!-- FORMULÁRIO COM AS DATAS: RECEBIDO, INSTALADO & REPROVADO -->
        <form id="spoolTrackingForm" onsubmit="event.preventDefault(); spoolSaveModalDates('${spool.id}');" style="display:flex; flex-direction:column; gap:14px;">
          
          <!-- 1. BLOCO DE RECEBIMENTO -->
          <div style="background:${spool.receivedDate ? '#f0f9ff' : '#ffffff'}; border:1.5px solid ${spool.receivedDate ? '#0284c7' : '#cbd5e1'}; border-radius:10px; padding:14px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
              <strong style="font-size:13px; color:#0369a1; display:flex; align-items:center; gap:6px;">
                <span>🟡</span> 1. Data de Recebimento na Obra
              </strong>
              ${spool.receivedDate ? `<span style="font-size:11px; font-weight:800; color:#0284c7; background:#e0f2fe; padding:2px 8px; border-radius:4px;">CONFIRMADO (${formatSpoolDateDisplay(spool.receivedDate)})${spool.receivedAt ? ` às ${formatSpoolTime(spool.receivedAt)}` : ''}</span>` : '<span style="font-size:11px; font-weight:700; color:#94a3b8;">NÃO RECEBIDO</span>'}
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
              <div>
                <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Data:</label>
                <input type="date" id="spoolModalRecDate" value="${spool.receivedDate || ''}" style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #cbd5e1; font-weight:700;">
              </div>
              <div>
                <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Horário de Recebimento:</label>
                <input type="time" id="spoolModalRecTime" value="${formatSpoolTime(spool.receivedAt) || (spool.receivedDate ? getLocalTimeStr() : '')}" style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #cbd5e1; font-weight:700; background:#ffffff;">
              </div>
            </div>
          </div>

          <!-- 2. BLOCO DE INSTALAÇÃO -->
          <div style="background:${spool.installedDate ? '#f0fdf4' : '#ffffff'}; border:1.5px solid ${spool.installedDate ? '#10b981' : '#cbd5e1'}; border-radius:10px; padding:14px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
              <strong style="font-size:13px; color:#065f46; display:flex; align-items:center; gap:6px;">
                <span>🟢</span> 2. Data de Instalação / Montagem
              </strong>
              ${spool.installedDate ? `<span style="font-size:11px; font-weight:800; color:#047857; background:#dcfce7; padding:2px 8px; border-radius:4px;">MONTADO (${formatSpoolDateDisplay(spool.installedDate)})${spool.installedAt ? ` às ${formatSpoolTime(spool.installedAt)}` : ''}</span>` : '<span style="font-size:11px; font-weight:700; color:#94a3b8;">NÃO MONTADO</span>'}
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
              <div>
                <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Data:</label>
                <input type="date" id="spoolModalInstDate" value="${spool.installedDate || ''}" style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #cbd5e1; font-weight:700;">
              </div>
              <div>
                <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Horário de Instalação:</label>
                <input type="time" id="spoolModalInstTime" value="${formatSpoolTime(spool.installedAt) || (spool.installedDate ? getLocalTimeStr() : '')}" style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #cbd5e1; font-weight:700; background:#ffffff;">
              </div>
            </div>
          </div>

          <!-- 3. BLOCO DE REPROVAÇÃO / QUARENTENA -->
          <div style="background:${spool.status === 'rejected' || spool.rejectedDate ? '#fef2f2' : '#ffffff'}; border:1.5px solid ${spool.status === 'rejected' || spool.rejectedDate ? '#ef4444' : '#cbd5e1'}; border-radius:10px; padding:14px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
              <strong style="font-size:13px; color:#b91c1c; display:flex; align-items:center; gap:6px;">
                <span>🔴</span> 3. Reprovação / Quarentena
              </strong>
              ${spool.status === 'rejected' || spool.rejectedDate ? `<span style="font-size:11px; font-weight:800; color:#b91c1c; background:#fee2e2; padding:2px 8px; border-radius:4px;">REPROVADO (${formatSpoolDateDisplay(spool.rejectedDate || '')})${spool.rejectedAt ? ` às ${formatSpoolTime(spool.rejectedAt)}` : ''}</span>` : '<span style="font-size:11px; font-weight:700; color:#94a3b8;">NÃO REPROVADO</span>'}
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:8px;">
              <div>
                <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Data da Reprovação:</label>
                <input type="date" id="spoolModalRejDate" value="${spool.rejectedDate || ''}" style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #cbd5e1; font-weight:700;">
              </div>
              <div>
                <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Horário de Reprovação:</label>
                <input type="time" id="spoolModalRejTime" value="${formatSpoolTime(spool.rejectedAt) || (spool.rejectedDate ? getLocalTimeStr() : '')}" style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #cbd5e1; font-weight:700; background:#ffffff;">
              </div>
            </div>
            <div>
              <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Motivo da Não-Conformidade / Quarentena:</label>
              <input type="text" id="spoolModalRejReason" placeholder="Ex.: Duplicidade enviada pela fábrica, defeito de solda, dimensional incorreto..." value="${esc(spool.rejectedReason || '')}" style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #cbd5e1; font-weight:700;">
            </div>
          </div>

          <!-- 4. BLOCO DE DEVOLUÇÃO -->
          <div style="background:${spool.status === 'returned' || spool.returnedDate ? '#fff7ed' : '#ffffff'};border:1.5px solid ${spool.status === 'returned' || spool.returnedDate ? '#f97316' : '#cbd5e1'};border-radius:10px;padding:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:13px;color:#9a3412;display:flex;align-items:center;gap:6px;"><span>↩️</span> 4. Devolução do Tubo</strong>
              ${spool.returnedDate ? `<span style="font-size:11px;font-weight:800;color:#9a3412;background:#ffedd5;padding:2px 8px;border-radius:4px;">DEVOLVIDO (${formatSpoolDateDisplay(spool.returnedDate)})${spool.returnedAt ? ` às ${formatSpoolTime(spool.returnedAt)}` : ''}</span>` : '<span style="font-size:11px;font-weight:700;color:#94a3b8;">NÃO DEVOLVIDO</span>'}
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:8px;">
              <label style="font-size:11px;font-weight:700;color:#475569;">Data da devolução:<input type="date" id="spoolModalReturnDate" value="${spool.returnedDate || ''}" style="display:block;width:100%;margin-top:4px;padding:8px 10px;border-radius:6px;border:1px solid #cbd5e1;font-weight:700;"></label>
              <label style="font-size:11px;font-weight:700;color:#475569;">Horário da devolução:<input type="time" id="spoolModalReturnTime" value="${formatSpoolTime(spool.returnedAt) || (spool.returnedDate ? getLocalTimeStr() : '')}" style="display:block;width:100%;margin-top:4px;padding:8px 10px;border-radius:6px;border:1px solid #cbd5e1;font-weight:700;"></label>
            </div>
            <label style="font-size:11px;font-weight:700;color:#475569;">Motivo / observação da devolução:<textarea id="spoolModalReturnReason" rows="2" placeholder="Digite o motivo real da devolução" style="display:block;width:100%;margin-top:4px;padding:8px 10px;border-radius:6px;border:1px solid #fdba74;font-weight:700;resize:vertical;">${esc(spool.returnedReason || '')}</textarea></label>
          </div>

          <!-- 5. PARTE / SEQUÊNCIA E SUBÁREA -->
          <div style="background:#faf5ff; border:1.5px solid #d8b4fe; border-radius:10px; padding:14px;">
            <strong style="font-size:13px; color:#6d28d9; display:flex; align-items:center; gap:6px; margin-bottom:10px;">
              <span>📦</span> 5. Identificação / Sequência do Spool
            </strong>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:10px; margin-bottom:10px;">
              <div>
                <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Parte / Sequência (Ex.: 1 de 2, 2 de 2):</label>
                <input type="text" id="spoolModalPart" placeholder="Ex.: 1 de 2" value="${esc(spool.part || '')}" style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #d8b4fe; font-weight:700;">
              </div>
              <div>
                <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Sub-área / Local Específico:</label>
                <input type="text" id="spoolModalSubArea" placeholder="Ex.: Chillers, Bombas Primárias..." value="${esc(spool.subArea || '')}" style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #d8b4fe; font-weight:700;">
              </div>
              <div>
                <label style="font-size:11px; font-weight:700; color:#166534; display:block; margin-bottom:4px;">Comprimento da tubulação (m):</label>
                <input type="number" min="0" step="0.001" inputmode="decimal" id="spoolModalLength" placeholder="Ex.: 5,418" value="${spoolLengthMeters(spool) ?? ''}" style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #86efac; background:#f0fdf4; font-weight:800;">
              </div>
            </div>
            <div>
              <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">📝 Observações / Notas do Spool:</label>
              <textarea id="spoolModalNotes" rows="2" placeholder="Observações técnicas, restrições, referências de isométrico..." style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #d8b4fe; font-weight:600; font-size:12px; resize:vertical;">${esc(spool.notes || '')}</textarea>
            </div>
          </div>

          <!-- 6. RESPONSÁVEL PELO APONTAMENTO -->
          <div>
            <label style="font-size:11px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Responsável pelo Apontamento / Montagem / Inspeção:</label>
            <input type="text" id="spoolModalResp" placeholder="Ex.: Pedro Alves, Equipe HVAC..." value="${esc(spool.installedBy || spool.receivedBy || spool.rejectedBy || spool.returnedBy || '')}" style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #cbd5e1; font-weight:700;">
          </div>

          <!-- ATALHOS RÁPIDOS -->
          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:4px;">
            <button type="button" class="button compact" style="background:#0284c7; color:#ffffff; font-weight:700;" onclick="const t = getLocalDateStr(); const cur = getLocalTimeStr(); document.getElementById('spoolModalRecDate').value = t; document.getElementById('spoolModalRecTime').value = cur;">
              🟡 Recebido Agora
            </button>
            <button type="button" class="button button-green compact" style="font-weight:700;" onclick="const t = getLocalDateStr(); const cur = getLocalTimeStr(); document.getElementById('spoolModalInstDate').value = t; document.getElementById('spoolModalInstTime').value = cur; document.getElementById('spoolModalRecDate').value = t; document.getElementById('spoolModalRecTime').value = cur; document.getElementById('spoolModalRejDate').value = ''; document.getElementById('spoolModalRejTime').value = ''; document.getElementById('spoolModalReturnDate').value = ''; document.getElementById('spoolModalReturnTime').value = '';">
              🟢 Montado Hoje (Mesmo Horário)
            </button>
            <button type="button" class="button compact" style="background:#ef4444; color:#ffffff; font-weight:700;" onclick="const t = getLocalDateStr(); const cur = getLocalTimeStr(); document.getElementById('spoolModalRejDate').value = t; document.getElementById('spoolModalRejTime').value = cur; document.getElementById('spoolModalInstDate').value = ''; document.getElementById('spoolModalInstTime').value = ''; document.getElementById('spoolModalReturnDate').value = ''; document.getElementById('spoolModalReturnTime').value = ''; document.getElementById('spoolModalRejReason').focus(); toast('Informe o motivo da reprovação');">
              🔴 Reprovar Hoje
            </button>
            <button type="button" class="button compact" style="background:#ea580c;color:#ffffff;font-weight:700;" onclick="const t=getLocalDateStr();const cur=getLocalTimeStr();document.getElementById('spoolModalReturnDate').value=t;document.getElementById('spoolModalReturnTime').value=cur;document.getElementById('spoolModalInstDate').value='';document.getElementById('spoolModalInstTime').value='';document.getElementById('spoolModalReturnReason').focus();toast('Informe o motivo da devolução');">↩️ Devolver Hoje</button>
            <button type="button" class="button button-dark compact" style="font-weight:700;" onclick="const cur = document.getElementById('spoolModalInstTime').value || document.getElementById('spoolModalRecTime').value || getLocalTimeStr(); document.getElementById('spoolModalRecTime').value = cur; document.getElementById('spoolModalInstTime').value = cur; toast('Horários igualados!');">
              ⏱️ Igualar Horários
            </button>
            <button type="button" class="button button-outline compact" style="color:#ef4444; border-color:#fca5a5; font-weight:700;" onclick="document.getElementById('spoolModalRecDate').value = ''; document.getElementById('spoolModalRecTime').value = ''; document.getElementById('spoolModalInstDate').value = ''; document.getElementById('spoolModalInstTime').value = ''; document.getElementById('spoolModalRejDate').value = ''; document.getElementById('spoolModalRejTime').value = ''; document.getElementById('spoolModalRejReason').value = ''; document.getElementById('spoolModalReturnDate').value = ''; document.getElementById('spoolModalReturnTime').value = ''; document.getElementById('spoolModalReturnReason').value = '';">
              ↩️ Limpar (Pendente)
            </button>
          </div>
        </form>
      </div>

      <div class="modal-foot" style="display:flex; justify-content:space-between; align-items:center;">
        <button type="button" class="button button-outline" onclick="closeModal()">Cancelar</button>
        <button type="button" class="button button-dark" onclick="spoolSaveModalDates('${spool.id}')" style="font-weight:800;">
          💾 Salvar Datas e Dados
        </button>
      </div>
    </div>
  `, 'modal-medium');
}

function spoolSaveModalDates(spoolId) {
  const item = spoolDb.find(s => s.id === spoolId);
  if (!item) return;

  const recDate = document.getElementById('spoolModalRecDate')?.value || '';
  const recTime = document.getElementById('spoolModalRecTime')?.value || '';
  const instDate = document.getElementById('spoolModalInstDate')?.value || '';
  const instTime = document.getElementById('spoolModalInstTime')?.value || '';
  const rejDate = document.getElementById('spoolModalRejDate')?.value || '';
  const rejTime = document.getElementById('spoolModalRejTime')?.value || '';
  const rejReason = document.getElementById('spoolModalRejReason')?.value.trim() || '';
  const returnDate = document.getElementById('spoolModalReturnDate')?.value || '';
  const returnTime = document.getElementById('spoolModalReturnTime')?.value || '';
  const returnReason = document.getElementById('spoolModalReturnReason')?.value.trim() || '';
  if (returnDate && !returnReason) return toast('Informe o motivo / observação da devolução.', true);
  if (rejDate && !rejReason) return toast('Informe o motivo da reprovação.', true);
  const resp = document.getElementById('spoolModalResp')?.value.trim() || '';
  const partVal = (document.getElementById('spoolModalPart')?.value || '').trim();
  const subAreaVal = (document.getElementById('spoolModalSubArea')?.value || '').trim();
  const notesVal = (document.getElementById('spoolModalNotes')?.value || '').trim();
  const lengthRaw = (document.getElementById('spoolModalLength')?.value || '').trim();
  const lengthVal = spoolParseLengthMeters(lengthRaw);
  if (lengthRaw && lengthVal === null) return toast('Informe um comprimento válido em metros.', true);

  // Salvar Parte, Subárea e Observações
  if (partVal !== undefined) item.part = partVal;
  if (subAreaVal !== undefined) item.subArea = subAreaVal;
  if (notesVal !== undefined) item.notes = notesVal;
  item.lengthMeters = lengthVal;

  item.receivedDate = recDate;
  item.receivedAt = recDate ? buildIsoFromLocalDateAndTime(recDate, recTime) : '';
  if (resp) item.receivedBy = resp;

  item.installedDate = instDate;
  item.installedAt = instDate ? buildIsoFromLocalDateAndTime(instDate, instTime) : '';
  if (resp) item.installedBy = resp;

  item.rejectedDate = rejDate;
  item.rejectedAt = rejDate ? buildIsoFromLocalDateAndTime(rejDate, rejTime) : '';
  item.rejectedReason = rejReason;
  if (rejDate && resp) item.rejectedBy = resp;

  item.returnedDate = returnDate;
  item.returnedAt = returnDate ? buildIsoFromLocalDateAndTime(returnDate, returnTime) : '';
  item.returnedReason = returnReason;
  if (returnDate && resp) item.returnedBy = resp;

  if (returnDate) {
    item.status = 'returned';
    item.installedDate = '';
    item.installedAt = '';
  } else if (rejDate) {
    item.status = 'rejected';
    item.installedDate = '';
    item.installedAt = '';
  } else if (instDate) {
    item.status = 'installed';
    item.rejectedDate = '';
    item.rejectedAt = '';
    item.rejectedReason = '';
    item.returnedDate = '';
    item.returnedAt = '';
    item.returnedBy = '';
    item.returnedReason = '';
    if (!item.receivedDate) {
      item.receivedDate = instDate;
      item.receivedAt = item.installedAt;
    }
  } else if (recDate) {
    item.status = 'received';
    item.rejectedDate = '';
    item.rejectedAt = '';
    item.rejectedReason = '';
    item.returnedDate = '';
    item.returnedAt = '';
    item.returnedBy = '';
    item.returnedReason = '';
  } else {
    item.status = 'not-started';
    item.receivedAt = '';
    item.installedAt = '';
    item.rejectedAt = '';
    item.receivedDate = '';
    item.installedDate = '';
    item.rejectedDate = '';
    item.rejectedReason = '';
    item.returnedDate = '';
    item.returnedAt = '';
    item.returnedBy = '';
    item.returnedReason = '';
  }

  spoolSaveAll(spoolDb);
  renderSpools();
  closeModal();

  if (item.status === 'returned') {
    toast(`↩️ Spool ${item.number} marcado como DEVOLVIDO em ${formatSpoolDateShort(item.returnedDate)} (${item.returnedReason})`);
  } else if (item.status === 'rejected') {
    toast(`🔴 Spool ${item.number} marcado como REPROVADO em ${formatSpoolDateShort(item.rejectedDate)}${item.rejectedReason ? ` (${item.rejectedReason})` : ''}`);
  } else {
    toast(`✅ Spool ${item.number}: Recebido ${item.receivedDate ? formatSpoolDateShort(item.receivedDate) + ' ' + formatSpoolTime(item.receivedAt) : '—'} | Instalado ${item.installedDate ? formatSpoolDateShort(item.installedDate) + ' ' + formatSpoolTime(item.installedAt) : '—'}`);
  }
}

// Exportações Globais
window.renderSpools = renderSpools;
window.spoolSelectSector = spoolSelectSector;
window.spoolSelectDh = spoolSelectDh;
window.spoolSetFilter = spoolSetFilter;
window.spoolSetStatusFilter = spoolSetStatusFilter;
window.spoolSetTypeFilter = spoolSetTypeFilter;
window.spoolSetDiameterFilter = spoolSetDiameterFilter;
window.spoolParseSearchTerms = spoolParseSearchTerms;
window.spoolMatchesTagToken = spoolMatchesTagToken;
window.spoolGetTagSearchSummary = spoolGetTagSearchSummary;
window.spoolSelectTagSearchResults = spoolSelectTagSearchResults;
window.spoolClearAllFilters = spoolClearAllFilters;
window.spoolShowAllMySpools = spoolShowAllMySpools;
window.spoolSetSelectedDate = spoolSetSelectedDate;
window.spoolSetDateFilterMode = spoolSetDateFilterMode;
window.spoolQuickFilterDay = spoolQuickFilterDay;
window.spoolClearDateFilter = spoolClearDateFilter;
window.spoolToggleStatus = spoolToggleStatus;
window.spoolHandleTubeTap = spoolHandleTubeTap;
window.spoolToggleSafeTapMode = spoolToggleSafeTapMode;
window.spoolToggleMapCollapse = spoolToggleMapCollapse;
window.spoolToggleMultiSelectMode = spoolToggleMultiSelectMode;
window.spoolToggleCardSelection = spoolToggleCardSelection;
window.spoolSelectAllVisible = spoolSelectAllVisible;
window.spoolOpenQuickActionModal = spoolOpenQuickActionModal;
window.spoolSaveQuickNote = spoolSaveQuickNote;
window.spoolSelectSubArea = spoolSelectSubArea;
window.spoolSetItemStatus = spoolSetItemStatus;
window.spoolPromptRejectItem = spoolPromptRejectItem;
window.spoolConfirmRejectItem = spoolConfirmRejectItem;
window.spoolPromptReturnItem = spoolPromptReturnItem;
window.spoolConfirmReturnItem = spoolConfirmReturnItem;
window.spoolBulkReject = spoolBulkReject;
window.spoolConfirmBulkReject = spoolConfirmBulkReject;
window.spoolBulkReturn = spoolBulkReturn;
window.spoolConfirmBulkReturn = spoolConfirmBulkReturn;
window.spoolOpenImportModal = spoolOpenImportModal;
window.spoolHandleExcelUpload = spoolHandleExcelUpload;
window.spoolConfirmImport = spoolConfirmImport;
window.spoolDownloadSampleSpreadsheet = spoolDownloadSampleSpreadsheet;
window.spoolExportUpdatedSpreadsheet = spoolExportUpdatedSpreadsheet;
window.spoolOpenExportModal = spoolOpenExportModal;
window.spoolOpenManualEntryModal = spoolOpenManualEntryModal;
window.spoolUpdateManualPartPreview = spoolUpdateManualPartPreview;
window.spoolSaveManualBatch = spoolSaveManualBatch;
window.spoolCopyDailyReport = spoolCopyDailyReport;
window.spoolCopyFilteredReport = spoolCopyFilteredReport;
window.spoolCopyReceivedDailyReport = spoolCopyReceivedDailyReport;
window.spoolCopyTagsOnly = spoolCopyTagsOnly;
window.spoolCopySelectedSpools = spoolCopySelectedSpools;
window.spoolOpenCopyModal = spoolOpenCopyModal;
window.spoolClearSectorData = spoolClearSectorData;
window.spoolOpenTrackingModal = spoolOpenTrackingModal;
window.spoolTotalCount = spoolTotalCount;
window.spoolDeleteItem = spoolDeleteItem;
window.spoolClearDh = spoolClearDh;
window.spoolToggleSelectAll = spoolToggleSelectAll;
window.spoolSetSelectionFromCheckbox = spoolSetSelectionFromCheckbox;
window.spoolUpdateSelection = spoolUpdateSelection;
window.spoolClearSelection = spoolClearSelection;
window.spoolOpenBulkEdit = spoolOpenBulkEdit;
window.spoolConfirmBulkEdit = spoolConfirmBulkEdit;
window.spoolOpenBulkDates = spoolOpenBulkDates;
window.spoolConfirmBulkDates = spoolConfirmBulkDates;
window.spoolToggleBulkDateRow = spoolToggleBulkDateRow;
window.spoolBulkDatesQuickFill = spoolBulkDatesQuickFill;
window.spoolBulkDelete = spoolBulkDelete;
window.spoolBulkSetStatus = spoolBulkSetStatus;
window.spoolDownloadSupercoreSpreadsheet = spoolDownloadSupercoreSpreadsheet;
window.spoolOpenReportPDF = spoolOpenReportPDF;
window.spoolSaveModalDates = spoolSaveModalDates;
window.formatSpoolDateDisplay = formatSpoolDateDisplay;
window.spoolSelectControlView = spoolSelectControlView;
window.spoolOpenAssetModal = spoolOpenAssetModal;
window.spoolSaveAsset = spoolSaveAsset;
window.spoolSetAssetStatus = spoolSetAssetStatus;
window.spoolPromptAssetException = spoolPromptAssetException;
window.spoolConfirmAssetException = spoolConfirmAssetException;
window.spoolDeleteAsset = spoolDeleteAsset;
window.spoolSetAuxSearch = spoolSetAuxSearch;
window.spoolSetAuxStatusFilter = spoolSetAuxStatusFilter;
window.spoolClearAuxFilters = spoolClearAuxFilters;
window.spoolForceSyncNow = spoolForceSyncNow;
window.spoolSetRenderPage = spoolSetRenderPage;
window.spoolScheduleRemoteSync = spoolScheduleRemoteSync;
window.spoolRecoverLegacyOfflineMutation = spoolRecoverLegacyOfflineMutation;
window.spoolClearSupportsInCurrentLocation = spoolClearSupportsInCurrentLocation;
window.spoolConfirmProtectedDelete = spoolConfirmProtectedDelete;
window.spoolCancelProtectedDelete = spoolCancelProtectedDelete;
window.spoolSetSortMode = spoolSetSortMode;
window.spoolSetCustomPageSize = spoolSetCustomPageSize;
let spoolAutoSupportsSynced = false;
let spoolAutoImportingSupports = false;
let spoolAutoSpoolsSynced = false;
let spoolAutoImportingSpools = false;

async function spoolEnsureProjectSpoolsLoaded() {
  if (spoolAutoImportingSpools || spoolAutoSpoolsSynced) return;
  if (!window.ProjetosVistas || typeof window.ProjetosVistas.importAllProjectSpools !== 'function') return;
  spoolAutoImportingSpools = true;
  try {
    const res = await window.ProjetosVistas.importAllProjectSpools(msg => {
      const b = document.getElementById('spoolSyncBadge');
      if (b && msg) b.textContent = `⏳ ${msg.slice(0, 48)}`;
    }, { onlyNew: true });
    spoolAutoSpoolsSynced = true;
    spoolAutoImportingSpools = false;
    if (res && (res.added > 0 || res.updated > 0)) {
      if (window.location.hash === '#spools') {
        renderSpools();
      }
      const keptMsg = res.preserved > 0 ? ` (${res.preserved} já cadastrados mantiveram o status)` : '';
      toast(`✅ ${res.added} spool(s) cadastrado(s) automaticamente dos projetos${keptMsg}!`);
    } else if (window.location.hash === '#spools') {
      const b = document.getElementById('spoolSyncBadge');
      if (b && b.textContent.startsWith('⏳')) {
        b.textContent = `Online (${spoolDb.length} spools)`;
      }
    }
  } catch (err) {
    console.warn('Auto-leitura de spools dos projetos falhou:', err);
    spoolAutoImportingSpools = false;
  }
}

async function spoolReconcileSupportsWithProjects() {
  if (!window.ProjetosVistas || typeof window.ProjetosVistas.reconcileProjectSupports !== 'function') {
    toast('Módulo de Projetos não está pronto ainda.', true);
    return;
  }
  const btn = document.getElementById('spoolReconcileSupportsBtn');
  const badge = document.getElementById('spoolSyncBadge');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Reconciliando…'; }
  try {
    const res = await window.ProjetosVistas.reconcileProjectSupports(msg => {
      if (badge && msg) badge.textContent = `⏳ ${msg.slice(0, 48)}`;
    });
    if (res && res.removed > 0) {
      toast(`✅ Reconciliação concluída: ${res.removed} suporte(s) pendente(s) excedente(s)/duplicado(s) removido(s)! Todos os marcados foram preservados.`);
    } else {
      toast('✅ Quantidades já estão alinhadas com os cadernos e pranchas.');
    }
    renderSpools();
  } catch (err) {
    console.error('Erro ao reconciliar suportes:', err);
    toast('Falha ao reconciliar suportes com os projetos.', true);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '🧹 Reconciliar Qtd.'; }
  }
}

async function spoolEnsureProjectSupportsLoaded() {
  if (spoolAutoImportingSupports || spoolAutoSupportsSynced) return;
  if (!window.ProjetosVistas || typeof window.ProjetosVistas.importAllProjectSupports !== 'function') return;
  spoolAutoImportingSupports = true;
  const badge = document.getElementById('spoolSyncBadge');
  if (badge) badge.textContent = '⏳ Lendo cadernos de suportes…';
  try {
    const res = await window.ProjetosVistas.importAllProjectSupports(msg => {
      const b = document.getElementById('spoolSyncBadge');
      if (b && msg) b.textContent = `⏳ ${msg.slice(0, 48)}`;
    });
    spoolAutoSupportsSynced = true;
    spoolAutoImportingSupports = false;
    if (window.location.hash === '#spools' || spoolControlView === 'supports') {
      renderSpools();
    }
    if (res && res.added > 0) {
      toast(`✅ ${res.added} suportes (${res.totalTypes} tipos) cadastrados automaticamente dos cadernos/projetos!`);
    }
  } catch (err) {
    console.warn('Auto-leitura de suportes dos projetos falhou:', err);
    spoolAutoImportingSupports = false;
  }
}

/* ==========================================================================
   RECEBIMENTO RÁPIDO POR TAG / QUANTIDADE (CONFERÊNCIA MATINAL)
   Permite dar entrada por saldo de TAG repetida sem precisar clicar um por um,
   registrando o canto/local de descarga e dando baixa automática na montagem.
   ========================================================================== */

function spoolBaseTagCode(rawNumber) {
  let txt = String(rawNumber || '').trim().toUpperCase();
  if (!txt) return '';
  txt = txt.replace(/\s*-\s*CH-\d+-[\d.]+-\d+$/i, '').trim();
  txt = txt.replace(/\s*#\d+$/i, '').trim();
  return txt;
}

function spoolConsumePoolReceivedOnInstall(targetItem, nowIso = new Date().toISOString()) {
  if (!targetItem || !Array.isArray(spoolDb)) return null;
  const targetBase = spoolBaseTagCode(targetItem.number);
  if (!targetBase) return null;
  const targetDh = normalizeDh(targetItem.dh);
  const targetArea = normalizeSector(targetItem.area || targetItem.sectorName || '');

  const candidates = spoolDb.filter(s =>
    s && s !== targetItem && s.status === 'received'
    && spoolBaseTagCode(s.number) === targetBase
    && normalizeDh(s.dh) === targetDh
  );
  if (!candidates.length) return null;

  // Prioriza: 1) marcados via Recebimento Rápido (receivedPool), 2) mesmo setor, 3) mais recente
  candidates.sort((a, b) => {
    const pDiff = (b.receivedPool ? 1 : 0) - (a.receivedPool ? 1 : 0);
    if (pDiff !== 0) return pDiff;
    const aSameArea = normalizeSector(a.area || a.sectorName || '') === targetArea ? 1 : 0;
    const bSameArea = normalizeSector(b.area || b.sectorName || '') === targetArea ? 1 : 0;
    if (bSameArea !== aSameArea) return bSameArea - aSameArea;
    return String(b.receivedAt || b.updatedAt || '').localeCompare(String(a.receivedAt || a.updatedAt || ''));
  });

  const donor = candidates[0];
  const snapshot = {
    receivedDate: donor.receivedDate || '',
    receivedAt: donor.receivedAt || '',
    receivedBy: donor.receivedBy || '',
    receivedLocation: donor.receivedLocation || ''
  };

  donor.status = 'not-started';
  donor.receivedDate = '';
  donor.receivedAt = '';
  donor.receivedBy = '';
  donor.receivedLocation = '';
  donor.receivedPool = false;
  donor.statusResetAt = nowIso;
  donor.updatedAt = nowIso;

  return snapshot;
}

let spoolQuickReceiveState = {
  search: '',
  dh: 'ALL',
  sector: 'all',
  date: '',
  location: '',
  onlyPending: true,
  sessionLog: []
};

function spoolQuickReceiveBuildGroups() {
  const dhFilter = spoolQuickReceiveState.dh || 'ALL';
  const sectorFilter = spoolQuickReceiveState.sector || 'all';
  const map = new Map();

  spoolDb.forEach(s => {
    if (!s || !s.number) return;
    const dh = normalizeDh(s.dh);
    if (dhFilter !== 'ALL' && dh !== normalizeDh(dhFilter)) return;
    const secId = normalizeSector(s.area || s.sectorName || '');
    if (sectorFilter !== 'all' && secId !== sectorFilter) return;

    const baseTag = spoolBaseTagCode(s.number);
    if (!baseTag) return;
    const key = `${dh}||${secId}||${baseTag}`;
    if (!map.has(key)) {
      map.set(key, {
        key,
        baseTag,
        dh,
        sectorId: secId,
        sectorName: spoolSectorDisplayName(s) || secId || '—',
        diameter: s.diameter || '',
        lengthMeters: spoolLengthMeters(s),
        items: [],
        total: 0,
        pending: 0,
        inYard: 0,
        installed: 0,
        rejected: 0,
        returned: 0,
        locations: new Set()
      });
    }
    const g = map.get(key);
    g.items.push(s);
    g.total += 1;
    if (!g.diameter && s.diameter) g.diameter = s.diameter;
    if (g.lengthMeters === null) g.lengthMeters = spoolLengthMeters(s);
    if (s.receivedLocation) g.locations.add(s.receivedLocation);

    const st = s.status || 'not-started';
    if (st === 'installed') g.installed += 1;
    else if (st === 'received') g.inYard += 1;
    else if (st === 'rejected') g.rejected += 1;
    else if (st === 'returned') g.returned += 1;
    else g.pending += 1;
  });

  const groups = Array.from(map.values()).map(g => ({
    ...g,
    receivedTotal: g.inYard + g.installed,
    missing: Math.max(0, g.total - (g.inYard + g.installed)),
    locationList: Array.from(g.locations)
  }));

  groups.sort((a, b) => a.baseTag.localeCompare(b.baseTag, 'pt-BR', { numeric: true }));
  return groups;
}

function spoolQuickReceiveFilteredGroups() {
  const allGroups = spoolQuickReceiveBuildGroups();
  const rawQuery = String(spoolQuickReceiveState.search || '').trim();
  const tokens = rawQuery
    ? rawQuery.split(/[\s,;\n]+/).map(t => t.trim().toUpperCase()).filter(Boolean)
    : [];

  return allGroups.filter(g => {
    if (spoolQuickReceiveState.onlyPending && !tokens.length && g.missing === 0) return false;
    if (!tokens.length) return true;
    return tokens.some(tok =>
      g.baseTag.includes(tok)
      || g.sectorName.toUpperCase().includes(tok)
      || g.dh.toUpperCase().includes(tok)
      || g.locationList.some(l => l.toUpperCase().includes(tok))
    );
  });
}

function spoolOpenQuickReceiveModal(initialTag = '') {
  spoolNormalizeSpoolsInPlace();
  const today = getLocalDateStr();
  spoolQuickReceiveState.date = spoolQuickReceiveState.date || today;
  spoolQuickReceiveState.dh = 'ALL';
  spoolQuickReceiveState.sector = 'all';
  spoolQuickReceiveState.location = '';
  spoolQuickReceiveState.search = initialTag ? spoolBaseTagCode(initialTag) : '';
  spoolQuickReceiveState.onlyPending = !initialTag;

  modal(`
    <div class="spool-qr-modal">
      ${modalHead('📥 Recebimento Rápido por TAG (Conferência Matinal)', 'Lance a quantidade recebida de cada TAG sem precisar clicar peça por peça. O Projeto 2D mostra o saldo (recebidos/total) automaticamente.')}
      <div class="modal-body spool-qr-body">
        <div class="spool-qr-controls" style="grid-template-columns: minmax(160px, 220px);">
          <label class="spool-qr-field">
            <span>📅 Data</span>
            <input type="date" id="spoolQrDate" value="${esc(spoolQuickReceiveState.date)}" onchange="spoolQuickReceiveUpdateField('date', this.value)" />
          </label>
        </div>

        <div class="spool-qr-search-row">
          <div class="spool-qr-search-wrap">
            <input type="search" id="spoolQrSearch" placeholder="🔍 Digite a TAG (ex.: 1479) ou cole várias (1479, 1502, 1610)..." value="${esc(spoolQuickReceiveState.search)}" oninput="spoolQuickReceiveUpdateField('search', this.value)" autocomplete="off" />
          </div>
          <label class="spool-qr-check">
            <input type="checkbox" id="spoolQrOnlyPending" ${spoolQuickReceiveState.onlyPending ? 'checked' : ''} onchange="spoolQuickReceiveUpdateField('onlyPending', this.checked)" />
            <span>Só faltantes</span>
          </label>
        </div>

        <div id="spoolQrSessionBar" class="spool-qr-session-bar"></div>
        <div id="spoolQrList" class="spool-qr-list"></div>
      </div>
      <div class="modal-footer" style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
        <button type="button" class="button button-green compact" onclick="spoolQuickReceiveCopySummary()" title="Copiar resumo desta conferência para WhatsApp">📋 Copiar Resumo WhatsApp</button>
        <button type="button" class="button button-dark compact" onclick="closeModal()">Concluir</button>
      </div>
    </div>
  `);

  spoolQuickReceiveRenderList();
  setTimeout(() => {
    const input = document.getElementById('spoolQrSearch');
    if (input) {
      input.focus();
      input.select();
    }
  }, 60);
}

function spoolQuickReceiveUpdateField(field, value) {
  spoolQuickReceiveState[field] = value;
  if (field === 'search' || field === 'dh' || field === 'sector' || field === 'onlyPending') {
    spoolQuickReceiveRenderList();
  }
}

function spoolQuickReceiveApply(groupKey, delta) {
  const amount = parseInt(delta, 10);
  if (!Number.isFinite(amount) || amount === 0) return;

  const groups = spoolQuickReceiveBuildGroups();
  const group = groups.find(g => g.key === groupKey);
  if (!group) return;

  const targetDate = spoolQuickReceiveState.date || getLocalDateStr();
  const now = new Date().toISOString();
  const user = (window.currentUser?.name) || 'Pedro Alves';
  const loc = String(spoolQuickReceiveState.location || '').trim();
  const isRepeated = group.total > 1;
  let changed = 0;
  let metersChanged = 0;

  if (amount > 0) {
    const pendings = group.items
      .filter(s => (s.status || 'not-started') === 'not-started')
      .sort((a, b) => {
        const pa = String(a.part || a.seq || '').match(/(\d+)/);
        const pb = String(b.part || b.seq || '').match(/(\d+)/);
        if (pa && pb) return parseInt(pa[1], 10) - parseInt(pb[1], 10);
        return String(a.id || '').localeCompare(String(b.id || ''));
      });
    const toMark = pendings.slice(0, amount);
    if (!toMark.length) {
      toast(`TAG ${group.baseTag} já está 100% recebida (${group.receivedTotal}/${group.total})!`);
      return;
    }
    toMark.forEach(item => {
      item.status = 'received';
      item.receivedDate = targetDate;
      item.receivedAt = now;
      item.receivedBy = user;
      if (loc) item.receivedLocation = loc;
      item.receivedPool = isRepeated;
      item.statusResetAt = '';
      item.updatedAt = now;
      changed += 1;
      metersChanged += (spoolLengthMeters(item) || 0);
      spoolLogDailyAction(item.number, item.area, 'received', targetDate);
    });
  } else {
    const removeCount = Math.abs(amount);
    const inYard = group.items
      .filter(s => s.status === 'received')
      .sort((a, b) => String(b.receivedAt || b.updatedAt || '').localeCompare(String(a.receivedAt || a.updatedAt || '')));
    const toUndo = inYard.slice(0, removeCount);
    if (!toUndo.length) {
      toast(`Não há tubos recebidos no pátio para estornar na TAG ${group.baseTag}.`, true);
      return;
    }
    toUndo.forEach(item => {
      item.status = 'not-started';
      item.receivedDate = '';
      item.receivedAt = '';
      item.receivedBy = '';
      item.receivedLocation = '';
      item.receivedPool = false;
      item.statusResetAt = now;
      item.updatedAt = now;
      changed -= 1;
      metersChanged -= (spoolLengthMeters(item) || 0);
    });
  }

  spoolQuickReceiveState.sessionLog.unshift({
    baseTag: group.baseTag,
    dh: group.dh,
    sectorName: group.sectorName,
    delta: changed,
    meters: metersChanged,
    location: loc,
    afterReceived: group.receivedTotal + changed,
    total: group.total,
    at: now
  });

  spoolSaveAll(spoolDb, { syncDelayMs: 250 });
  if (typeof spoolFlushPendingItemEvents === 'function') spoolFlushPendingItemEvents().catch(() => false);
  spoolQuickReceiveRenderList();
  if (spoolControlView === 'planta3d' && window.ProjetosVistas?.refreshSpools) {
    window.ProjetosVistas.refreshSpools();
  } else {
    renderSpools();
  }

  const afterRec = group.receivedTotal + changed;
  if (changed > 0) {
    toast(`🟡 TAG ${group.baseTag}: +${changed} recebido(s) → ${afterRec}/${group.total} na obra${loc ? ` (${loc})` : ''}`);
  } else if (changed < 0) {
    toast(`↩️ TAG ${group.baseTag}: ${changed} estornado(s) → ${afterRec}/${group.total} na obra`);
  }
}

function spoolQuickReceiveSubmitCustom(event, groupKey, inputId) {
  if (event) event.preventDefault();
  const input = document.getElementById(inputId);
  if (!input) return;
  const val = parseInt(input.value, 10);
  if (!Number.isFinite(val) || val <= 0) {
    toast('Informe uma quantidade maior que zero.', true);
    return;
  }
  spoolQuickReceiveApply(groupKey, val);
}

function spoolQuickReceiveRenderList() {
  const listEl = document.getElementById('spoolQrList');
  const sessionEl = document.getElementById('spoolQrSessionBar');
  if (!listEl) return;

  if (sessionEl) {
    const netCount = spoolQuickReceiveState.sessionLog.reduce((sum, e) => sum + e.delta, 0);
    const netMeters = spoolQuickReceiveState.sessionLog.reduce((sum, e) => sum + (e.meters || 0), 0);
    if (spoolQuickReceiveState.sessionLog.length) {
      const recent = spoolQuickReceiveState.sessionLog.slice(0, 5)
        .map(e => `<span class="spool-qr-chip">${e.delta > 0 ? `+${e.delta}` : e.delta} TAG <b>${esc(e.baseTag)}</b> (${e.afterReceived}/${e.total})</span>`)
        .join('');
      sessionEl.innerHTML = `
        <div class="spool-qr-session-inner">
          <div><strong>📦 Conferência atual:</strong> ${netCount >= 0 ? '+' : ''}${netCount} tubo(s) · ${formatSpoolMeters(Math.max(0, netMeters), '0 m')}</div>
          <div class="spool-qr-chips">${recent}</div>
        </div>
      `;
      sessionEl.style.display = 'block';
    } else {
      sessionEl.style.display = 'none';
    }
  }

  const groups = spoolQuickReceiveFilteredGroups();
  if (!groups.length) {
    listEl.innerHTML = `
      <div class="spool-qr-empty">
        Nenhuma TAG encontrada para este filtro.${spoolQuickReceiveState.onlyPending ? ' Desmarque <b>"Só faltantes"</b> para ver TAGs já 100% recebidas.' : ''}
      </div>
    `;
    return;
  }

  const maxShow = 60;
  const slice = groups.slice(0, maxShow);
  listEl.innerHTML = slice.map((g, idx) => {
    const pct = g.total ? Math.round((g.receivedTotal / g.total) * 100) : 0;
    const isFull = g.missing === 0;
    const isPartial = g.inYard > 0 && g.missing > 0;
    const inputId = `spoolQrQty_${idx}`;
    const safeKey = esc(g.key).replace(/'/g, '&#39;');
    const unitMeta = [g.diameter, g.lengthMeters !== null ? formatSpoolMeters(g.lengthMeters) : ''].filter(Boolean).join(' · ');
    const locBadge = g.locationList.length ? `<span class="spool-qr-loc">📍 ${esc(g.locationList.join(', '))}</span>` : '';

    return `
      <div class="spool-qr-card ${isFull ? 'is-full' : (isPartial ? 'is-partial' : '')}">
        <div class="spool-qr-card-main">
          <div class="spool-qr-card-head">
            <strong class="spool-qr-tag">TAG ${esc(g.baseTag)}</strong>
            <span class="spool-qr-ratio ${isFull ? 'is-full' : (g.receivedTotal > 0 ? 'is-partial' : '')}">${g.receivedTotal}/${g.total} recebidos</span>
            ${unitMeta ? `<span class="spool-qr-meta">${esc(unitMeta)}</span>` : ''}
            ${locBadge}
          </div>
          <div class="spool-qr-card-sub">
            <span>${esc(g.dh)} · ${esc(g.sectorName)}</span>
            <span>🟡 No pátio: <b>${g.inYard}</b></span>
            <span>🟢 Instalados: <b>${g.installed}</b></span>
            <span>⚪ Faltam: <b>${g.missing}</b></span>
          </div>
          <div class="spool-qr-bar"><i style="width:${pct}%"></i></div>
        </div>
        <div class="spool-qr-actions">
          <button type="button" class="spool-qr-btn is-minus" onclick="spoolQuickReceiveApply('${safeKey}', -1)" ${g.inYard <= 0 ? 'disabled' : ''} title="Estornar 1 unidade recebida no pátio">-1</button>
          <button type="button" class="spool-qr-btn is-add" onclick="spoolQuickReceiveApply('${safeKey}', 1)" ${g.missing <= 0 ? 'disabled' : ''}>+1</button>
          ${g.missing >= 5 ? `<button type="button" class="spool-qr-btn is-add" onclick="spoolQuickReceiveApply('${safeKey}', 5)">+5</button>` : ''}
          ${g.missing > 1 ? `
            <form class="spool-qr-custom" onsubmit="spoolQuickReceiveSubmitCustom(event, '${safeKey}', '${inputId}')">
              <input type="number" id="${inputId}" min="1" max="${g.missing}" placeholder="Qtd" inputmode="numeric" />
              <button type="submit" class="spool-qr-btn is-confirm" title="Lançar quantidade digitada">✓</button>
            </form>
          ` : ''}
          ${g.missing > 0 ? `<button type="button" class="spool-qr-btn is-all" onclick="spoolQuickReceiveApply('${safeKey}', ${g.missing})" title="Marcar todas as ${g.missing} restantes como recebidas">Tudo (${g.missing})</button>` : `<span class="spool-qr-done">✓ Completo</span>`}
        </div>
      </div>
    `;
  }).join('') + (groups.length > maxShow
    ? `<div class="spool-qr-more">Mostrando ${maxShow} de ${groups.length} TAGs. Digite o número da TAG acima para filtrar instantaneamente.</div>`
    : '');
}

function spoolQuickReceiveCopySummary() {
  if (!spoolQuickReceiveState.sessionLog.length) {
    toast('Nenhum tubo lançado nesta conferência ainda.', true);
    return;
  }
  const byTag = new Map();
  spoolQuickReceiveState.sessionLog.forEach(e => {
    const key = `${e.dh}||${e.sectorName}||${e.baseTag}`;
    const prev = byTag.get(key) || { ...e, delta: 0, meters: 0 };
    prev.delta += e.delta;
    prev.meters += (e.meters || 0);
    prev.afterReceived = e.afterReceived;
    if (e.location) prev.location = e.location;
    byTag.set(key, prev);
  });
  const rows = Array.from(byTag.values()).filter(r => r.delta > 0);
  if (!rows.length) {
    toast('Saldo líquido da conferência é zero.', true);
    return;
  }
  const totalQty = rows.reduce((s, r) => s + r.delta, 0);
  const totalMeters = rows.reduce((s, r) => s + (r.meters || 0), 0);
  const dateStr = formatSpoolDateDisplay(spoolQuickReceiveState.date || getLocalDateStr());
  const lines = [
    `📥 *CONFERÊNCIA DE RECEBIMENTO DE SPOOLS — ${dateStr}*`,
    `Total conferido: *+${totalQty} tubos* (${formatSpoolMeters(totalMeters, '0 m')})`,
    ''
  ];
  rows.forEach(r => {
    lines.push(`• *TAG ${r.baseTag}* (${r.dh} · ${r.sectorName}): *+${r.delta}* → ${r.afterReceived}/${r.total} na obra${r.location ? ` · 📍 ${r.location}` : ''}`);
  });
  copyTextToClipboard(lines.join('\n'), `Resumo de ${totalQty} tubos copiado para o WhatsApp!`);
}

window.spoolBaseTagCode = spoolBaseTagCode;
window.spoolConsumePoolReceivedOnInstall = spoolConsumePoolReceivedOnInstall;
window.spoolOpenQuickReceiveModal = spoolOpenQuickReceiveModal;
window.spoolQuickReceiveUpdateField = spoolQuickReceiveUpdateField;
window.spoolQuickReceiveApply = spoolQuickReceiveApply;
window.spoolQuickReceiveSubmitCustom = spoolQuickReceiveSubmitCustom;
window.spoolQuickReceiveCopySummary = spoolQuickReceiveCopySummary;
window.spoolClassifySupportLocation = spoolClassifySupportLocation;
window.spoolResolveCanonicalSector = spoolResolveCanonicalSector;
window.spoolIsRawPranchaSectorLabel = spoolIsRawPranchaSectorLabel;
window.spoolSanitizeSubArea = spoolSanitizeSubArea;
window.spoolNormalizeSpoolsInPlace = spoolNormalizeSpoolsInPlace;
window.spoolSetAuxDh = spoolSetAuxDh;
window.spoolSetAuxSector = spoolSetAuxSector;
window.spoolSetAuxSubArea = spoolSetAuxSubArea;
window.spoolSetAuxTypeFilter = spoolSetAuxTypeFilter;
window.spoolSetAuxSourceFilter = spoolSetAuxSourceFilter;
window.spoolSetAuxPage = spoolSetAuxPage;
window.spoolToggleAuxShowAll = spoolToggleAuxShowAll;
window.spoolAuxToggleSelect = spoolAuxToggleSelect;
window.spoolAuxTogglePageSelection = spoolAuxTogglePageSelection;
window.spoolAuxSelectAllFiltered = spoolAuxSelectAllFiltered;
window.spoolAuxClearSelection = spoolAuxClearSelection;
window.spoolAuxBulkSetStatus = spoolAuxBulkSetStatus;
window.spoolEnsureProjectSupportsLoaded = spoolEnsureProjectSupportsLoaded;
window.spoolEnsureProjectSpoolsLoaded = spoolEnsureProjectSpoolsLoaded;
window.spoolToggleShowAllPages = spoolToggleShowAllPages;
