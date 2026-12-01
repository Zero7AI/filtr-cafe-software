import {
  buildMonthlySummary,
  computeMonthlyPayroll,
  formatDayOfWeekShort,
  formatWorkedDuration,
  normalizeStaffKey,
  resolveAttendanceSheetStatusLabel,
} from './attendance';
import {
  BillLedgerRow,
  formatBillCell,
  SkuPriceHistoryMatrix,
} from './inventory';
import { formatIstTime } from './ist';
import { AttendanceLog, StaffMemberProfile, StaffRosterMember } from './types';

/**
 * Pure TypeScript zero-dependency OOXML (.xlsx) workbook generator.
 * Produces a valid Store-mode ZIP archive with 2 worksheets:
 *  1. "SKU Price History"
 *  2. "Bill Ledger"
 */
export function buildSkuPriceHistoryXlsx(
  matrix: SkuPriceHistoryMatrix,
  ledger: BillLedgerRow[],
  includeDateInCells: boolean = true
): Uint8Array {
  const entries: Array<{ name: string; data: Uint8Array }> = [
    { name: '[Content_Types].xml', data: utf8(contentTypesXml()) },
    { name: '_rels/.rels', data: utf8(rootRelsXml()) },
    { name: 'xl/_rels/workbook.xml.rels', data: utf8(workbookRelsXml()) },
    { name: 'xl/workbook.xml', data: utf8(workbookXml('SKU Price History', 'Bill Ledger')) },
    { name: 'xl/styles.xml', data: utf8(stylesXml()) },
    { name: 'xl/worksheets/sheet1.xml', data: utf8(buildPriceHistorySheetXml(matrix, includeDateInCells)) },
    { name: 'xl/worksheets/sheet2.xml', data: utf8(buildBillLedgerSheetXml(ledger)) },
  ];
  return createZipStore(entries);
}

/**
 * Generates an Attendance & Roster Payroll Excel (.xlsx) workbook with 2 worksheets:
 *  1. "Roster Summary" — Per-employee monthly attendance & salary ledger
 *  2. "Daily Attendance" — Day-by-day IST check-in / check-out / status sheet
 */
export function buildAttendanceSheetXlsx(
  monthKey: string,
  todayDateKey: string,
  roster: StaffRosterMember[],
  monthLogs: AttendanceLog[],
  profiles: Record<string, StaffMemberProfile>
): Uint8Array {
  const activeRoster = roster
    .filter((m) => m.isActive && m.orgRole !== 'ADMIN')
    .sort((a, b) => a.name.localeCompare(b.name));

  const summaries = activeRoster.map((member) => {
    const summary = buildMonthlySummary(
      monthKey,
      member.name,
      monthLogs,
      member.joinedDateKey,
      todayDateKey,
      member.weeklyOffDayOfWeek
    );
    const profile =
      profiles[member.id] || profiles[normalizeStaffKey(member.name)] || null;
    const payroll = computeMonthlyPayroll(monthKey, summary, profile);
    return { member, summary, payroll };
  });

  const rosterParts: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>',
    '<cols>',
    '<col min="1" max="1" width="24" customWidth="1"/>',
    '<col min="2" max="5" width="14" customWidth="1"/>',
    '<col min="6" max="14" width="15" customWidth="1"/>',
    '</cols>',
    '<sheetData>',
  ];
  const rosterHeaders = [
    'Staff Name',
    'Role',
    'Shift',
    'Weekly Off',
    'Month',
    'Present Days',
    'Leave Days',
    'Weekly Offs',
    'Paid Days',
    'Worked Hours',
    'Attendance %',
    'Monthly Salary (INR)',
    'Earned Till Date (INR)',
    'Net Payable (+Bonus INR)',
  ];
  rosterParts.push('<row r="1">');
  rosterHeaders.forEach((h, i) => rosterParts.push(inlineCell(i, 1, h, 1)));
  rosterParts.push('</row>');

  summaries.forEach(({ member, summary, payroll }, idx) => {
    const r = idx + 2;
    rosterParts.push(`<row r="${r}">`);
    rosterParts.push(inlineCell(0, r, member.name, 4));
    rosterParts.push(inlineCell(1, r, member.roleTitle || 'Barista', 0));
    rosterParts.push(inlineCell(2, r, member.shiftLabel || 'Full Day', 0));
    rosterParts.push(inlineCell(3, r, formatDayOfWeekShort(member.weeklyOffDayOfWeek), 0));
    rosterParts.push(inlineCell(4, r, monthKey, 0));
    rosterParts.push(numCell(5, r, summary.presentDays, 5));
    rosterParts.push(numCell(6, r, payroll.leaveDays, payroll.leaveDays > 0 ? 2 : 0));
    rosterParts.push(numCell(7, r, payroll.weeklyOffDays, 0));
    rosterParts.push(numCell(8, r, payroll.paidDaysTillDate, 4));
    rosterParts.push(inlineCell(9, r, formatWorkedDuration(summary.totalWorkedMinutes), 0));
    rosterParts.push(inlineCell(10, r, `${summary.attendancePercent}%`, 4));
    rosterParts.push(numCell(11, r, payroll.monthlySalary, 0));
    rosterParts.push(numCell(12, r, payroll.earnedTillDate, 5));
    rosterParts.push(numCell(13, r, payroll.netPayableTillDate, 4));
    rosterParts.push('</row>');
  });
  rosterParts.push('</sheetData></worksheet>');

  // Sheet 2: Daily Attendance Punch Sheet
  const dailyParts: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<sheetViews><sheetView workbookViewId="0"><pane xSplit="2" ySplit="1" topLeftCell="C2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>',
    '<cols>',
    '<col min="1" max="1" width="14" customWidth="1"/>',
    '<col min="2" max="2" width="22" customWidth="1"/>',
    '<col min="3" max="6" width="16" customWidth="1"/>',
    '<col min="7" max="9" width="22" customWidth="1"/>',
    '</cols>',
    '<sheetData>',
  ];
  const dailyHeaders = [
    'Date (IST)',
    'Staff Name',
    'Status',
    'Check-In (IST)',
    'Check-Out (IST)',
    'Worked Hours',
    'Check-In GPS (m)',
    'Check-Out GPS (m)',
    'Notes',
  ];
  dailyParts.push('<row r="1">');
  dailyHeaders.forEach((h, i) => dailyParts.push(inlineCell(i, 1, h, 1)));
  dailyParts.push('</row>');

  let rowIdx = 2;
  const nowMs = Date.now();
  const coveredLogIds = new Set<string>();
  const flatRows: Array<{
    dateKey: string;
    staffName: string;
    status: string;
    styleId: number;
    checkIn: string;
    checkOut: string;
    worked: string;
    inDist: string;
    outDist: string;
    notes: string;
  }> = [];

  for (const { member, summary } of summaries) {
    for (const day of summary.days) {
      if (day.status === 'UPCOMING' || day.status === 'NOT_JOINED') continue;
      const log = day.log;
      if (log) coveredLogIds.add(log.id);
      const statusLabel = resolveAttendanceSheetStatusLabel(day.status, day.dateKey, log, todayDateKey, nowMs);
      const styleId =
        statusLabel === 'PRESENT' || statusLabel === 'ON DUTY'
          ? 5
          : statusLabel === 'MISSED CHECK-OUT'
            ? 3
            : statusLabel === 'ABSENT'
              ? 2
              : 0;
      const workedMins =
        log && log.checkOutTimestamp > 0
          ? log.workedMinutes || Math.floor((log.checkOutTimestamp - log.checkInTimestamp) / 60000)
          : 0;
      flatRows.push({
        dateKey: day.dateKey,
        staffName: member.name,
        status: statusLabel,
        styleId,
        checkIn: log?.checkInTimestamp ? formatIstTime(log.checkInTimestamp) : '—',
        checkOut: log?.checkOutTimestamp ? formatIstTime(log.checkOutTimestamp) : '—',
        worked:
          log && log.checkOutTimestamp > 0
            ? formatWorkedDuration(workedMins)
            : statusLabel === 'ON DUTY'
              ? 'On Duty'
              : statusLabel === 'MISSED CHECK-OUT'
                ? 'Missing Out'
                : '—',
        inDist: log?.checkInDistanceMeters ? `${Math.round(log.checkInDistanceMeters)}m` : '—',
        outDist: log?.checkOutDistanceMeters ? `${Math.round(log.checkOutDistanceMeters)}m` : '—',
        notes: log?.notes || '',
      });
    }
  }

  for (const extra of monthLogs) {
    if (coveredLogIds.has(extra.id)) continue;
    const isClosed = extra.checkOutTimestamp > 0;
    const rawStatus = extra.checkInTimestamp <= 0 ? 'ABSENT' : isClosed ? 'PRESENT' : 'ON_DUTY';
    const statusLabel = resolveAttendanceSheetStatusLabel(rawStatus, extra.dateKey, extra, todayDateKey, nowMs);
    flatRows.push({
      dateKey: extra.dateKey,
      staffName: extra.staffName,
      status: statusLabel,
      styleId: statusLabel === 'ABSENT' ? 2 : statusLabel === 'MISSED CHECK-OUT' ? 3 : 5,
      checkIn: extra.checkInTimestamp ? formatIstTime(extra.checkInTimestamp) : '—',
      checkOut: extra.checkOutTimestamp ? formatIstTime(extra.checkOutTimestamp) : '—',
      worked: isClosed
        ? formatWorkedDuration(
            extra.workedMinutes || Math.floor((extra.checkOutTimestamp - extra.checkInTimestamp) / 60000)
          )
        : '—',
      inDist: extra.checkInDistanceMeters ? `${Math.round(extra.checkInDistanceMeters)}m` : '—',
      outDist: extra.checkOutDistanceMeters ? `${Math.round(extra.checkOutDistanceMeters)}m` : '—',
      notes: extra.notes || '',
    });
  }

  flatRows.sort((a, b) =>
    a.dateKey === b.dateKey
      ? a.staffName.localeCompare(b.staffName)
      : b.dateKey.localeCompare(a.dateKey)
  );

  for (const fr of flatRows) {
    dailyParts.push(`<row r="${rowIdx}">`);
    dailyParts.push(inlineCell(0, rowIdx, fr.dateKey, 0));
    dailyParts.push(inlineCell(1, rowIdx, fr.staffName, 4));
    dailyParts.push(inlineCell(2, rowIdx, fr.status, fr.styleId));
    dailyParts.push(inlineCell(3, rowIdx, fr.checkIn, 0));
    dailyParts.push(inlineCell(4, rowIdx, fr.checkOut, 0));
    dailyParts.push(inlineCell(5, rowIdx, fr.worked, 0));
    dailyParts.push(inlineCell(6, rowIdx, fr.inDist, 0));
    dailyParts.push(inlineCell(7, rowIdx, fr.outDist, 0));
    dailyParts.push(inlineCell(8, rowIdx, fr.notes, 0));
    dailyParts.push('</row>');
    rowIdx++;
  }
  dailyParts.push('</sheetData></worksheet>');

  const entries: Array<{ name: string; data: Uint8Array }> = [
    { name: '[Content_Types].xml', data: utf8(contentTypesXml()) },
    { name: '_rels/.rels', data: utf8(rootRelsXml()) },
    { name: 'xl/_rels/workbook.xml.rels', data: utf8(workbookRelsXml()) },
    {
      name: 'xl/workbook.xml',
      data: utf8(workbookXml('Roster Summary', 'Daily Attendance')),
    },
    { name: 'xl/styles.xml', data: utf8(stylesXml()) },
    { name: 'xl/worksheets/sheet1.xml', data: utf8(rosterParts.join('')) },
    { name: 'xl/worksheets/sheet2.xml', data: utf8(dailyParts.join('')) },
  ];
  return createZipStore(entries);
}

const encoder = new TextEncoder();
function utf8(s: string): Uint8Array {
  return encoder.encode(s);
}

function colLetter(zeroBasedIdx: number): string {
  let n = zeroBasedIdx;
  let res = '';
  while (n >= 0) {
    res = String.fromCharCode(65 + (n % 26)) + res;
    n = Math.floor(n / 26) - 1;
  }
  return res;
}

function xmlEscape(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function inlineCell(colIdx: number, rowNum: number, value: string, styleId: number): string {
  const ref = `${colLetter(colIdx)}${rowNum}`;
  return `<c r="${ref}" s="${styleId}" t="inlineStr"><is><t>${xmlEscape(value)}</t></is></c>`;
}

function numCell(colIdx: number, rowNum: number, value: number, styleId: number): string {
  const ref = `${colLetter(colIdx)}${rowNum}`;
  const formatted =
    Math.abs(value - Math.round(value)) < 0.0001
      ? String(Math.round(value))
      : value.toFixed(2);
  return `<c r="${ref}" s="${styleId}"><v>${formatted}</v></c>`;
}

function buildPriceHistorySheetXml(
  matrix: SkuPriceHistoryMatrix,
  includeDateInCells: boolean
): string {
  const billColsCount = Math.max(1, matrix.maxBillColumns);
  const totalCols = 4 + billColsCount;
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>',
    '<cols>',
    '<col min="1" max="1" width="30" customWidth="1"/>',
    '<col min="2" max="2" width="16" customWidth="1"/>',
    '<col min="3" max="4" width="20" customWidth="1"/>',
    `<col min="5" max="${totalCols}" width="16" customWidth="1"/>`,
    '</cols>',
    '<sheetData>',
  ];

  const headers = ['SKU Name', 'Unit / Weight', 'Latest Price (INR)', 'Price Change vs First (%)'];
  for (let b = 1; b <= billColsCount; b++) headers.push(`Bill ${b}`);
  parts.push('<row r="1">');
  headers.forEach((h, i) => parts.push(inlineCell(i, 1, h, 1)));
  parts.push('</row>');

  matrix.rows.forEach((row, idx) => {
    const rNum = idx + 2;
    parts.push(`<row r="${rNum}">`);
    parts.push(inlineCell(0, rNum, row.skuName, 4));
    parts.push(inlineCell(1, rNum, row.unitWeightLabel, 0));
    parts.push(numCell(2, rNum, row.latestPrice, 4));

    const pct = row.priceChangeVsFirstPct;
    const pctStyle = pct !== null && pct > 0 ? 2 : pct !== null && pct < 0 ? 5 : 0;
    const pctText =
      pct !== null ? `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%` : '0.0%';
    parts.push(inlineCell(3, rNum, pctText, pctStyle));

    for (let bIdx = 0; bIdx < billColsCount; bIdx++) {
      const bill = row.bills[bIdx];
      if (!bill) {
        parts.push(inlineCell(4 + bIdx, rNum, '', 0));
      } else if (bill.isUnitAnomaly) {
        parts.push(inlineCell(4 + bIdx, rNum, formatBillCell(bill, includeDateInCells), 3));
      } else if (includeDateInCells) {
        parts.push(inlineCell(4 + bIdx, rNum, formatBillCell(bill, true), 0));
      } else {
        parts.push(numCell(4 + bIdx, rNum, bill.price, 0));
      }
    }
    parts.push('</row>');
  });

  parts.push('</sheetData></worksheet>');
  return parts.join('');
}

function buildBillLedgerSheetXml(ledger: BillLedgerRow[]): string {
  const headers = [
    'Bill ID',
    'Date',
    'Supplier',
    'SKU Name (Raw)',
    'Matched SKU',
    'Quantity',
    'Unit',
    'Unit Price (INR)',
    'Subtotal (INR)',
    'Normalized Rate (INR)',
    'Status',
    'Notes',
  ];
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
    '<cols>',
    '<col min="1" max="1" width="18" customWidth="1"/>',
    '<col min="2" max="2" width="22" customWidth="1"/>',
    '<col min="3" max="5" width="26" customWidth="1"/>',
    '<col min="6" max="11" width="15" customWidth="1"/>',
    '<col min="12" max="12" width="30" customWidth="1"/>',
    '</cols>',
    '<sheetData>',
    '<row r="1">',
    ...headers.map((h, i) => inlineCell(i, 1, h, 1)),
    '</row>',
  ];

  ledger.forEach((l, idx) => {
    const rNum = idx + 2;
    const statusStyle = l.statusLabel === 'CHECK UNIT' ? 3 : 0;
    parts.push(`<row r="${rNum}">`);
    parts.push(inlineCell(0, rNum, l.orderId, 0));
    parts.push(inlineCell(1, rNum, l.dateFormatted, 0));
    parts.push(inlineCell(2, rNum, l.supplierName, 0));
    parts.push(inlineCell(3, rNum, l.rawItemName, 0));
    parts.push(inlineCell(4, rNum, l.matchedSkuName, 4));
    parts.push(numCell(5, rNum, l.quantity, 0));
    parts.push(inlineCell(6, rNum, l.unit, 0));
    parts.push(numCell(7, rNum, l.unitPrice, 0));
    parts.push(numCell(8, rNum, l.subtotal, 0));
    parts.push(numCell(9, rNum, l.normalizedPrice, 4));
    parts.push(inlineCell(10, rNum, l.statusLabel, statusStyle));
    parts.push(inlineCell(11, rNum, l.notes, 0));
    parts.push('</row>');
  });

  parts.push('</sheetData></worksheet>');
  return parts.join('');
}

function contentTypesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;
}

function rootRelsXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;
}

function workbookRelsXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;
}

function workbookXml(sheet1Name: string, sheet2Name: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${xmlEscape(sheet1Name)}" sheetId="1" r:id="rId1"/>
    <sheet name="${xmlEscape(sheet2Name)}" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;
}

function stylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="5">
    <font><sz val="11"/><color rgb="FF18181B"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFB91C1C"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFB45309"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF15803D"/><name val="Calibri"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF09090B"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
  </fills>
  <borders count="1">
    <border><left/><right/><top/><bottom/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="6">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><font><b/></font></xf>
    <xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>
  </cellXfs>
</styleSheet>`;
}

// CRC32 + Store ZIP Writer
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function createZipStore(entries: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = utf8(entry.name);
    const crc = crc32(entry.data);
    const size = entry.data.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // Store
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, entry.data);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    centralParts.push(cd);

    offset += localHeader.length + size;
  }

  const cdSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out;
}
