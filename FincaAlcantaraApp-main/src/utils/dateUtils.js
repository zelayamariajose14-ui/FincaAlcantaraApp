/**
 * Utilidades de fechas locales (evita desfases UTC de toISOString en Centroamérica/América).
 */

export const DIAS_SEMANA = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
  'Domingo',
];

export const DIAS_LABORALES = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
];

const MESES_CORTOS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

/**
 * Convierte un objeto Date a YYYY-MM-DD en hora local.
 */
export function toLocalISODate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parsea YYYY-MM-DD como Date local (mediodía para evitar cambios de horario).
 */
export function parseLocalISODate(isoStr) {
  if (!isoStr || typeof isoStr !== 'string') return new Date();
  const [y, m, d] = isoStr.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

/**
 * Retorna el inicio (Lunes) y fin (Domingo) de la semana con desplazamiento `weekOffset` (0 = actual, -1 = anterior).
 */
export function getWeekRange(weekOffset = 0, baseDate = new Date()) {
  const ref = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 12, 0, 0, 0);
  const day = ref.getDay(); // 0 = Dom, 1 = Lun ... 6 = Sab
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(ref);
  monday.setDate(ref.getDate() + diffToMonday + weekOffset * 7);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  const startISO = toLocalISODate(monday);
  const endISO = toLocalISODate(sunday);

  return {
    startDate: monday,
    endDate: sunday,
    startISO,
    endISO,
    label: formatWeekRangeLabel(startISO, endISO),
  };
}

/**
 * Retorna la lista de días de la semana (Lunes..Domingo) con su fecha ISO exacta.
 */
export function getWeekDaysWithDates(weekOffset = 0) {
  const { startDate } = getWeekRange(weekOffset);
  const todayISO = toLocalISODate(new Date());

  return DIAS_SEMANA.map((nombre, index) => {
    const d = new Date(startDate);
    d.setDate(startDate.getDate() + index);
    const iso = toLocalISODate(d);
    return {
      nombre,
      fechaISO: iso,
      corta: `${d.getDate()} ${MESES_CORTOS[d.getMonth()]}`,
      esHoy: iso === todayISO,
    };
  });
}

export function formatShortDate(isoStr) {
  if (!isoStr) return '';
  const d = parseLocalISODate(isoStr);
  return `${d.getDate()} ${MESES_CORTOS[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatWeekRangeLabel(startISO, endISO) {
  const s = parseLocalISODate(startISO);
  const e = parseLocalISODate(endISO);
  const sLabel = `${s.getDate()} ${MESES_CORTOS[s.getMonth()]}`;
  const eLabel = `${e.getDate()} ${MESES_CORTOS[e.getMonth()]} ${e.getFullYear()}`;
  return `${sLabel} - ${eLabel}`;
}

export function getTodayDayName() {
  const dayNum = new Date().getDay();
  return dayNum === 0 ? 'Domingo' : DIAS_SEMANA[dayNum - 1];
}
