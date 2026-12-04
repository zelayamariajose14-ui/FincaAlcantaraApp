import { Platform, Share } from 'react-native';
import { formatShortDate } from './dateUtils';

/**
 * Escapa texto para HTML seguro.
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Escapa texto para literales PDF y lo normaliza a WinAnsi (Latin-1).
 */
function sanitizePdfText(value) {
  const str = String(value ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"');
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code === 92 || code === 40 || code === 41) {
      out += '\\' + str[i];
    } else if (code >= 32 && code <= 255) {
      out += str[i];
    } else {
      out += '?';
    }
  }
  return out;
}

function truncateText(text, maxLen) {
  const s = String(text ?? '');
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(1, maxLen - 3))}...`;
}

function stringToLatin1Bytes(str) {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i += 1) {
    bytes[i] = str.charCodeAt(i) & 0xff;
  }
  return bytes;
}

/**
 * Genera un documento PDF 1.4 binario válido en memoria (sin dependencias externas).
 * Formato A4 (595 x 842 pt) con soporte multipágina automático.
 */
export function buildWeeklyReportPdfBytes({
  weekLabel,
  startISO,
  endISO,
  tarifaSemana,
  planillaRows,
  dailyRecords,
  generatedAt,
}) {
  const PAGE_W = 595;
  const PAGE_H = 842;
  const MARGIN_L = 40;
  const MARGIN_R = 40;
  const CONTENT_W = PAGE_W - MARGIN_L - MARGIN_R;

  const pages = [];
  let cmds = [];
  let y = PAGE_H - 45;

  const pushPage = () => {
    if (cmds.length > 0) {
      pages.push(cmds.join('\n'));
      cmds = [];
    }
    y = PAGE_H - 45;
  };

  const ensureSpace = (needed, onNewPage) => {
    if (y - needed < 52) {
      pushPage();
      if (onNewPage) onNewPage();
    }
  };

  const addText = (x, yPos, text, font = 'F1', size = 10, rgb = [0.17, 0.12, 0.08]) => {
    cmds.push(
      `BT /${font} ${size} Tf ${rgb[0]} ${rgb[1]} ${rgb[2]} rg 1 0 0 1 ${x.toFixed(2)} ${yPos.toFixed(2)} Tm (${sanitizePdfText(text)}) Tj ET`
    );
  };

  const addRect = (x, yBottom, w, h, fillRgb, strokeRgb = null) => {
    let op = 'f';
    let colorStr = `${fillRgb[0]} ${fillRgb[1]} ${fillRgb[2]} rg`;
    if (strokeRgb) {
      colorStr += ` ${strokeRgb[0]} ${strokeRgb[1]} ${strokeRgb[2]} RG 0.6 w`;
      op = 'B';
    }
    cmds.push(`${colorStr} ${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${op}`);
  };

  const addLine = (x1, y1, x2, y2, rgb = [0.85, 0.81, 0.76], width = 0.6) => {
    cmds.push(`${rgb[0]} ${rgb[1]} ${rgb[2]} RG ${width} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  };

  // Totales generales
  const totalLibras = planillaRows.reduce((acc, r) => acc + Number(r.libras || 0), 0);
  const totalPago = planillaRows.reduce((acc, r) => acc + Number(r.pago || 0), 0);
  const totalDiasAsistidos = planillaRows.reduce((acc, r) => acc + Number(r.dias || 0), 0);
  const totalAusencias = planillaRows.reduce((acc, r) => acc + Number(r.ausencias || 0), 0);

  // Encabezado principal
  addRect(MARGIN_L, y - 54, CONTENT_W, 60, [0.36, 0.23, 0.13]);
  addRect(MARGIN_L, y - 57, CONTENT_W, 3, [0.79, 0.16, 0.16]);
  addText(MARGIN_L + 14, y - 16, 'FINCA ALCANTARA - REPORTE SEMANAL', 'F2', 15, [1, 1, 1]);
  addText(
    MARGIN_L + 14,
    y - 34,
    `Semana: ${weekLabel} (${startISO} al ${endISO})`,
    'F1',
    10,
    [0.97, 0.94, 0.9]
  );
  addText(
    MARGIN_L + 14,
    y - 47,
    `Emitido: ${generatedAt}  |  Tarifa vigente de referencia: L. ${Number(tarifaSemana).toFixed(2)} / lb`,
    'F1',
    8.5,
    [0.92, 0.87, 0.8]
  );
  y -= 74;

  // Cajas de resumen
  const boxW = (CONTENT_W - 18) / 4;
  const summaryBoxes = [
    { label: 'TRABAJADORES', value: String(planillaRows.length) },
    { label: 'ASISTENCIAS', value: `${totalDiasAsistidos} dias` },
    { label: 'TOTAL CORTADO', value: `${totalLibras.toFixed(2)} Lbs` },
    { label: 'TOTAL PLANILLA', value: `L. ${totalPago.toFixed(2)}` },
  ];
  summaryBoxes.forEach((box, idx) => {
    const bx = MARGIN_L + idx * (boxW + 6);
    addRect(bx, y - 42, boxW, 42, [0.98, 0.97, 0.96], [0.85, 0.8, 0.74]);
    addText(bx + 8, y - 15, box.label, 'F2', 7.5, [0.48, 0.4, 0.32]);
    addText(bx + 8, y - 32, box.value, 'F2', 11.5, idx === 3 ? [0.79, 0.16, 0.16] : [0.17, 0.54, 0.24]);
  });
  y -= 62;

  // Tabla 1: Resumen de Planilla por Trabajador
  const drawPlanillaHeader = () => {
    addText(MARGIN_L, y, '1. RESUMEN DE PLANILLA Y ASISTENCIA POR TRABAJADOR', 'F2', 11, [0.36, 0.23, 0.13]);
    y -= 14;
    addRect(MARGIN_L, y - 18, CONTENT_W, 20, [0.36, 0.23, 0.13]);
    addText(MARGIN_L + 6, y - 12, 'Trabajador', 'F2', 8.5, [1, 1, 1]);
    addText(MARGIN_L + 165, y - 12, 'Identidad', 'F2', 8.5, [1, 1, 1]);
    addText(MARGIN_L + 275, y - 12, 'Asist.', 'F2', 8.5, [1, 1, 1]);
    addText(MARGIN_L + 315, y - 12, 'Aus.', 'F2', 8.5, [1, 1, 1]);
    addText(MARGIN_L + 355, y - 12, 'Libras', 'F2', 8.5, [1, 1, 1]);
    addText(MARGIN_L + 425, y - 12, 'Total Pagar', 'F2', 8.5, [1, 1, 1]);
    y -= 20;
  };

  drawPlanillaHeader();

  if (planillaRows.length === 0) {
    addRect(MARGIN_L, y - 24, CONTENT_W, 24, [0.99, 0.98, 0.97], [0.9, 0.87, 0.83]);
    addText(MARGIN_L + 10, y - 15, 'Sin registros de asistencia o pesaje en esta semana.', 'F1', 9, [0.48, 0.4, 0.32]);
    y -= 32;
  } else {
    planillaRows.forEach((row, idx) => {
      ensureSpace(24, drawPlanillaHeader);
      const rowBg = idx % 2 === 0 ? [1, 1, 1] : [0.98, 0.97, 0.96];
      addRect(MARGIN_L, y - 18, CONTENT_W, 18, rowBg);
      addLine(MARGIN_L, y - 18, MARGIN_L + CONTENT_W, y - 18, [0.9, 0.87, 0.83], 0.4);
      addText(MARGIN_L + 6, y - 12, truncateText(row.nombre, 27), 'F2', 8.5);
      addText(MARGIN_L + 165, y - 12, truncateText(row.identidad || '-', 18), 'F1', 8.2, [0.4, 0.33, 0.27]);
      addText(MARGIN_L + 280, y - 12, String(row.dias || 0), 'F1', 8.5, [0.17, 0.54, 0.24]);
      addText(MARGIN_L + 318, y - 12, String(row.ausencias || 0), 'F1', 8.5, [0.79, 0.16, 0.16]);
      addText(MARGIN_L + 355, y - 12, `${Number(row.libras || 0).toFixed(2)}`, 'F1', 8.5);
      addText(MARGIN_L + 425, y - 12, `L. ${Number(row.pago || 0).toFixed(2)}`, 'F2', 8.5, [0.36, 0.23, 0.13]);
      y -= 18;
    });

    // Fila Total
    ensureSpace(26, drawPlanillaHeader);
    addRect(MARGIN_L, y - 20, CONTENT_W, 20, [0.94, 0.92, 0.88], [0.78, 0.72, 0.65]);
    addText(MARGIN_L + 6, y - 13, 'TOTAL GENERAL SEMANA', 'F2', 8.8, [0.36, 0.23, 0.13]);
    addText(MARGIN_L + 280, y - 13, String(totalDiasAsistidos), 'F2', 8.8, [0.17, 0.54, 0.24]);
    addText(MARGIN_L + 318, y - 13, String(totalAusencias), 'F2', 8.8, [0.79, 0.16, 0.16]);
    addText(MARGIN_L + 355, y - 13, `${totalLibras.toFixed(2)}`, 'F2', 8.8);
    addText(MARGIN_L + 425, y - 13, `L. ${totalPago.toFixed(2)}`, 'F2', 9.2, [0.79, 0.16, 0.16]);
    y -= 34;
  }

  // Tabla 2: Detalle de Asistencia y Pesajes Diarios
  const drawDetailHeader = () => {
    addText(MARGIN_L, y, '2. DETALLE DIARIO DE ASISTENCIA Y PESAJES', 'F2', 11, [0.36, 0.23, 0.13]);
    y -= 14;
    addRect(MARGIN_L, y - 18, CONTENT_W, 20, [0.17, 0.54, 0.24]);
    addText(MARGIN_L + 6, y - 12, 'Fecha', 'F2', 8.5, [1, 1, 1]);
    addText(MARGIN_L + 85, y - 12, 'Trabajador', 'F2', 8.5, [1, 1, 1]);
    addText(MARGIN_L + 255, y - 12, 'Asistencia', 'F2', 8.5, [1, 1, 1]);
    addText(MARGIN_L + 335, y - 12, 'Libras', 'F2', 8.5, [1, 1, 1]);
    addText(MARGIN_L + 395, y - 12, 'Tarifa', 'F2', 8.5, [1, 1, 1]);
    addText(MARGIN_L + 455, y - 12, 'Monto', 'F2', 8.5, [1, 1, 1]);
    y -= 20;
  };

  ensureSpace(64);
  drawDetailHeader();

  if (dailyRecords.length === 0) {
    addRect(MARGIN_L, y - 24, CONTENT_W, 24, [0.99, 0.98, 0.97], [0.9, 0.87, 0.83]);
    addText(MARGIN_L + 10, y - 15, 'No se registraron movimientos diarios en este rango de fechas.', 'F1', 9, [0.48, 0.4, 0.32]);
    y -= 30;
  } else {
    dailyRecords.forEach((rec, idx) => {
      ensureSpace(22, drawDetailHeader);
      const rowBg = idx % 2 === 0 ? [1, 1, 1] : [0.98, 0.97, 0.96];
      const lbs = Number(rec.Libras || 0);
      const pago = Number(rec.pago_estimado || 0);
      const rateUsed = lbs > 0 ? pago / lbs : Number(tarifaSemana || 0);
      const isAusente = rec.Asistencia === 'Ausente';

      addRect(MARGIN_L, y - 17, CONTENT_W, 17, rowBg);
      addLine(MARGIN_L, y - 17, MARGIN_L + CONTENT_W, y - 17, [0.92, 0.89, 0.85], 0.35);
      addText(MARGIN_L + 6, y - 12, rec.fecha || '', 'F1', 8.2);
      addText(MARGIN_L + 85, y - 12, truncateText(rec.trabajadorNombre || 'Desconocido', 28), 'F1', 8.2);
      addText(
        MARGIN_L + 255,
        y - 12,
        rec.Asistencia || 'Presente',
        'F2',
        8.2,
        isAusente ? [0.79, 0.16, 0.16] : [0.17, 0.54, 0.24]
      );
      addText(MARGIN_L + 335, y - 12, `${lbs.toFixed(2)}`, 'F1', 8.2);
      addText(MARGIN_L + 395, y - 12, `L. ${rateUsed.toFixed(2)}`, 'F1', 8.2, [0.45, 0.38, 0.3]);
      addText(MARGIN_L + 455, y - 12, `L. ${pago.toFixed(2)}`, 'F2', 8.2);
      y -= 17;
    });
  }

  // Firmas al final
  ensureSpace(65);
  y -= 24;
  addLine(MARGIN_L + 20, y, MARGIN_L + 210, y, [0.4, 0.35, 0.3], 0.7);
  addLine(MARGIN_L + 305, y, MARGIN_L + 495, y, [0.4, 0.35, 0.3], 0.7);
  addText(MARGIN_L + 45, y - 13, 'Elaborado / Administracion', 'F1', 8.5, [0.45, 0.38, 0.3]);
  addText(MARGIN_L + 345, y - 13, 'Revisado / Autorizado', 'F1', 8.5, [0.45, 0.38, 0.3]);

  pushPage();

  // Pie de página con paginación
  const totalPages = pages.length;
  const finalizedPages = pages.map((pageCmds, idx) => {
    const footer = [
      `0.85 0.81 0.76 RG 0.5 w ${MARGIN_L} 34 m ${MARGIN_L + CONTENT_W} 34 l S`,
      `BT /F1 8 Tf 0.5 0.45 0.4 rg 1 0 0 1 ${MARGIN_L} 22 Tm (${sanitizePdfText('Finca Alcantara - Gestion Cafetalera')}) Tj ET`,
      `BT /F1 8 Tf 0.5 0.45 0.4 rg 1 0 0 1 ${PAGE_W - 110} 22 Tm (${sanitizePdfText(`Pagina ${idx + 1} de ${totalPages}`)}) Tj ET`,
    ].join('\n');
    return `${pageCmds}\n${footer}`;
  });

  // Ensamblaje de objetos PDF 1.4
  const objects = [];
  const addObj = (content) => {
    objects.push(content);
    return objects.length;
  };

  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  const pagesPlaceholderId = addObj(''); // se rellena después
  const pageIds = [];

  finalizedPages.forEach((streamStr) => {
    const streamBytesLen = streamStr.length;
    const contentId = addObj(`<< /Length ${streamBytesLen} >>\nstream\n${streamStr}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesPlaceholderId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  });

  objects[pagesPlaceholderId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesPlaceholderId} 0 R >>`);

  // Construir binario final con tabla xref exacta
  const parts = [];
  const offsets = [0];
  let currentOffset = 0;

  const pushStr = (s) => {
    const b = stringToLatin1Bytes(s);
    parts.push(b);
    currentOffset += b.length;
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  objects.forEach((objBody, idx) => {
    offsets.push(currentOffset);
    pushStr(`${idx + 1} 0 obj\n${objBody}\nendobj\n`);
  });

  const xrefOffset = currentOffset;
  pushStr(`xref\n0 ${objects.length + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i <= objects.length; i += 1) {
    const off = String(offsets[i]).padStart(10, '0');
    pushStr(`${off} 00000 n \n`);
  }

  pushStr(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

  const totalLen = parts.reduce((acc, arr) => acc + arr.length, 0);
  const result = new Uint8Array(totalLen);
  let pos = 0;
  parts.forEach((arr) => {
    result.set(arr, pos);
    pos += arr.length;
  });

  return result;
}

/**
 * Genera HTML limpio listo para imprimir / Guardar como PDF desde el navegador.
 */
export function buildWeeklyReportHtml({
  weekLabel,
  startISO,
  endISO,
  tarifaSemana,
  planillaRows,
  dailyRecords,
  generatedAt,
}) {
  const totalLibras = planillaRows.reduce((acc, r) => acc + Number(r.libras || 0), 0);
  const totalPago = planillaRows.reduce((acc, r) => acc + Number(r.pago || 0), 0);
  const totalDias = planillaRows.reduce((acc, r) => acc + Number(r.dias || 0), 0);
  const totalAus = planillaRows.reduce((acc, r) => acc + Number(r.ausencias || 0), 0);

  const summaryRowsHtml = planillaRows.length
    ? planillaRows
        .map(
          (r) => `
      <tr>
        <td><strong>${escapeHtml(r.nombre)}</strong></td>
        <td>${escapeHtml(r.identidad || '-')}</td>
        <td class="num green">${Number(r.dias || 0)}</td>
        <td class="num red">${Number(r.ausencias || 0)}</td>
        <td class="num">${Number(r.libras || 0).toFixed(2)} lbs</td>
        <td class="num strong">L. ${Number(r.pago || 0).toFixed(2)}</td>
      </tr>`
        )
        .join('')
    : `<tr><td colspan="6" class="empty">Sin registros en esta semana.</td></tr>`;

  const detailRowsHtml = dailyRecords.length
    ? dailyRecords
        .map((rec) => {
          const lbs = Number(rec.Libras || 0);
          const pago = Number(rec.pago_estimado || 0);
          const rate = lbs > 0 ? pago / lbs : Number(tarifaSemana || 0);
          const isAus = rec.Asistencia === 'Ausente';
          return `
      <tr>
        <td>${escapeHtml(formatShortDate(rec.fecha))}</td>
        <td>${escapeHtml(rec.trabajadorNombre || 'Desconocido')}</td>
        <td class="${isAus ? 'red' : 'green'}"><strong>${escapeHtml(rec.Asistencia || 'Presente')}</strong></td>
        <td class="num">${lbs.toFixed(2)} lbs</td>
        <td class="num">L. ${rate.toFixed(2)}</td>
        <td class="num strong">L. ${pago.toFixed(2)}</td>
      </tr>`;
        })
        .join('')
    : `<tr><td colspan="6" class="empty">No hay entregas ni asistencias registradas en esta semana.</td></tr>`;

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<title>Reporte Semanal Finca Alcántara (${escapeHtml(startISO)})</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #2c1e14; margin: 0; padding: 16px; background: #fff; }
  .header { background: #5c3a21; color: #fff; padding: 16px 20px; border-radius: 8px; border-bottom: 4px solid #c92a2a; margin-bottom: 16px; }
  .header h1 { margin: 0 0 4px; font-size: 20px; }
  .header p { margin: 2px 0; font-size: 12px; opacity: 0.92; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
  .kpi { border: 1px solid #dfd5c9; background: #fcfbfa; border-radius: 8px; padding: 10px 12px; }
  .kpi-label { font-size: 10px; color: #7a6552; font-weight: 700; text-transform: uppercase; }
  .kpi-val { font-size: 17px; font-weight: 800; color: #2b8a3e; margin-top: 4px; }
  .kpi-val.red { color: #c92a2a; }
  h2 { font-size: 14px; color: #5c3a21; margin: 18px 0 8px; border-left: 4px solid #2b8a3e; padding-left: 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 16px; }
  th { background: #5c3a21; color: #fff; text-align: left; padding: 8px; font-size: 11px; }
  th.num, td.num { text-align: right; }
  td { padding: 7px 8px; border-bottom: 1px solid #ebe3d9; }
  tr:nth-child(even) td { background: #faf8f5; }
  tfoot td { background: #f0eae1 !important; font-weight: 800; border-top: 2px solid #5c3a21; }
  .green { color: #2b8a3e; }
  .red { color: #c92a2a; }
  .strong { font-weight: 700; }
  .empty { text-align: center; color: #8c7355; padding: 16px; }
  .signatures { display: flex; justify-content: space-between; margin-top: 38px; padding: 0 24px; }
  .sig { width: 38%; border-top: 1px solid #5c3a21; text-align: center; padding-top: 6px; font-size: 11px; color: #7a6552; }
  @media print {
    body { padding: 0; }
    .header { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
</head>
<body>
  <div class="header">
    <h1>Finca Alcántara — Reporte Semanal</h1>
    <p>Semana: <strong>${escapeHtml(weekLabel)}</strong> (${escapeHtml(startISO)} al ${escapeHtml(endISO)})</p>
    <p>Emitido: ${escapeHtml(generatedAt)} | Tarifa de referencia: L. ${Number(tarifaSemana).toFixed(2)} / lb</p>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="kpi-label">Trabajadores</div><div class="kpi-val">${planillaRows.length}</div></div>
    <div class="kpi"><div class="kpi-label">Asistencias</div><div class="kpi-val">${totalDias} días</div></div>
    <div class="kpi"><div class="kpi-label">Total Cortado</div><div class="kpi-val">${totalLibras.toFixed(2)} Lbs</div></div>
    <div class="kpi"><div class="kpi-label">Total Planilla</div><div class="kpi-val red">L. ${totalPago.toFixed(2)}</div></div>
  </div>
  <h2>1. Resumen de Planilla por Trabajador</h2>
  <table>
    <thead>
      <tr>
        <th>Trabajador</th>
        <th>Identidad</th>
        <th class="num">Asistencias</th>
        <th class="num">Ausencias</th>
        <th class="num">Libras</th>
        <th class="num">Total a Pagar</th>
      </tr>
    </thead>
    <tbody>${summaryRowsHtml}</tbody>
    <tfoot>
      <tr>
        <td colspan="2">TOTAL GENERAL SEMANA</td>
        <td class="num green">${totalDias}</td>
        <td class="num red">${totalAus}</td>
        <td class="num">${totalLibras.toFixed(2)} lbs</td>
        <td class="num red">L. ${totalPago.toFixed(2)}</td>
      </tr>
    </tfoot>
  </table>
  <h2>2. Detalle Diario de Asistencia y Pesajes</h2>
  <table>
    <thead>
      <tr>
        <th>Fecha</th>
        <th>Trabajador</th>
        <th>Asistencia</th>
        <th class="num">Libras</th>
        <th class="num">Tarifa</th>
        <th class="num">Monto</th>
      </tr>
    </thead>
    <tbody>${detailRowsHtml}</tbody>
  </table>
  <div class="signatures">
    <div class="sig">Elaborado / Administración</div>
    <div class="sig">Revisado / Autorizado</div>
  </div>
</body>
</html>`;
}

/**
 * Descarga el PDF en navegador/PWA.
 */
export function downloadWeeklyPdfWeb(reportData) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  const pdfBytes = buildWeeklyReportPdfBytes(reportData);
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const filename = `Planilla_Finca_Alcantara_${reportData.startISO}_al_${reportData.endISO}.pdf`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return filename;
}

/**
 * Abre diálogo nativo de impresión/guardar PDF usando un iframe oculto en Web.
 */
export function printWeeklyReportWeb(reportData) {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return false;
  const html = buildWeeklyReportHtml(reportData);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return false;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) document.body.removeChild(iframe);
      }, 1500);
    }
  }, 250);
  return true;
}

/**
 * Comparte el reporte PDF (Web Share API con archivo PDF si está disponible, o Share nativo).
 */
export async function shareWeeklyReport(reportData) {
  const filename = `Planilla_Finca_Alcantara_${reportData.startISO}_al_${reportData.endISO}.pdf`;
  const totalLibras = reportData.planillaRows.reduce((acc, r) => acc + Number(r.libras || 0), 0);
  const totalPago = reportData.planillaRows.reduce((acc, r) => acc + Number(r.pago || 0), 0);

  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.share) {
    const pdfBytes = buildWeeklyReportPdfBytes(reportData);
    const pdfFile = new File([pdfBytes], filename, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
      await navigator.share({
        title: `Planilla Finca Alcántara (${reportData.weekLabel})`,
        text: `Resumen semanal: ${totalLibras.toFixed(2)} lbs | Total L. ${totalPago.toFixed(2)}`,
        files: [pdfFile],
      });
      return 'shared-file';
    }
  }

  if (Platform.OS === 'web') {
    downloadWeeklyPdfWeb(reportData);
    return 'downloaded-fallback';
  }

  const lineas = reportData.planillaRows.map(
    (r) => `- ${r.nombre}: ${r.dias} días | ${Number(r.libras).toFixed(2)} lbs | L. ${Number(r.pago).toFixed(2)}`
  );
  const mensaje = [
    `FINCA ALCÁNTARA - REPORTE SEMANAL`,
    `Semana: ${reportData.weekLabel} (${reportData.startISO} al ${reportData.endISO})`,
    `Tarifa de referencia: L. ${Number(reportData.tarifaSemana).toFixed(2)} / lb`,
    `Total Libras: ${totalLibras.toFixed(2)} lbs`,
    `Total Planilla: L. ${totalPago.toFixed(2)}`,
    ``,
    `Detalle por trabajador:`,
    ...(lineas.length ? lineas : ['(Sin movimientos esta semana)']),
  ].join('\n');

  await Share.share({
    title: `Planilla Finca Alcántara (${reportData.weekLabel})`,
    message: mensaje,
  });
  return 'shared-text';
}
