import assert from 'node:assert/strict';
import {
  buildGoogleSheetsAttendancePayload,
  buildMonthlySummary,
  isWithinOvernightWindowIst,
  resolveAttendanceSheetStatusLabel,
} from './attendance';
import {
  formatIstHm24,
  formatIstTime,
  getIstDateKey,
  parseIstDateAndTimeMs,
} from './ist';
import { buildAttendanceSheetXlsx } from './xlsx';
import { AttendanceLog, StaffRosterMember } from './types';

function runAttendanceDomainTests() {
  // 1. Explicit IST time parsing (24h, 12h, overnight +1d, invalid inputs return null)
  const ms24 = parseIstDateAndTimeMs('2026-12-01', '14:30');
  const ms12 = parseIstDateAndTimeMs('2026-12-01', '2:30 PM');
  assert.ok(ms24 !== null && ms24 === ms12);
  assert.equal(formatIstHm24(ms24), '14:30');
  assert.match(formatIstTime(ms24), /02:30\s*pm/i);

  const msNext = parseIstDateAndTimeMs('2026-12-01', '12:45 AM', true);
  assert.ok(msNext !== null && msNext > ms24);
  assert.equal(getIstDateKey(msNext), '2026-12-02');

  assert.equal(parseIstDateAndTimeMs('2026-12-01', ''), null);
  assert.equal(parseIstDateAndTimeMs('2026-12-01', '25:99'), null);
  assert.equal(parseIstDateAndTimeMs('2026-12-01', '14'), null);
  assert.equal(parseIstDateAndTimeMs('bad-date', '10:00'), null);

  // 2. Overnight closing (< 5 AM IST & <= 18h) stays ON DUTY vs missed check-out at 10 AM next day
  const nov30In = parseIstDateAndTimeMs('2026-11-30', '14:00')!;
  const dec1OneAm = parseIstDateAndTimeMs('2026-12-01', '01:00')!;
  const dec1TenAm = parseIstDateAndTimeMs('2026-12-01', '10:00')!;

  assert.equal(isWithinOvernightWindowIst(nov30In, dec1OneAm), true);
  assert.equal(isWithinOvernightWindowIst(nov30In, dec1TenAm), false);

  const openNov30Log: AttendanceLog = {
    id: '2026-11-30_kanha',
    dateKey: '2026-11-30',
    monthKey: '2026-11',
    staffName: 'KANHA',
    deviceId: 'dev-1',
    checkInTimestamp: nov30In,
    checkInLat: 0,
    checkInLng: 0,
    checkInDistanceMeters: 15,
    checkOutTimestamp: 0,
    checkOutLat: 0,
    checkOutLng: 0,
    checkOutDistanceMeters: 0,
    workedMinutes: 0,
    notes: '',
    updatedAt: nov30In,
  };

  assert.equal(
    resolveAttendanceSheetStatusLabel('ON_DUTY', '2026-11-30', openNov30Log, '2026-12-01', dec1OneAm),
    'ON DUTY'
  );
  assert.equal(
    resolveAttendanceSheetStatusLabel('ON_DUTY', '2026-11-30', openNov30Log, '2026-12-01', dec1TenAm),
    'MISSED CHECK-OUT'
  );

  // 3. Google Sheets payload + .xlsx generator
  const roster: StaffRosterMember[] = [
    {
      id: 'kanha',
      name: 'KANHA',
      roleTitle: 'Barista',
      shiftLabel: 'Full Day',
      weeklyOffDayOfWeek: 0,
      joinedDateKey: '2026-11-28',
      isActive: true,
      updatedAt: 1,
      colorHex: '#16A34A',
      orgRole: 'STAFF',
    },
  ];
  const sheetsPayload = buildGoogleSheetsAttendancePayload(
    '2026-11',
    '2026-11-30',
    roster,
    [openNov30Log],
    dec1OneAm
  );
  assert.equal(sheetsPayload.rosterSummaryRows.length, 1);
  assert.ok(sheetsPayload.punchRows.length >= 1);

  const xlsxBytes = buildAttendanceSheetXlsx('2026-11', '2026-11-30', roster, [openNov30Log], {});
  assert.ok(xlsxBytes.length > 500);
  // ZIP magic bytes PK\x03\x04
  assert.equal(xlsxBytes[0], 0x50);
  assert.equal(xlsxBytes[1], 0x4b);
  assert.equal(xlsxBytes[2], 0x03);
  assert.equal(xlsxBytes[3], 0x04);

  const summaryCheck = buildMonthlySummary('2026-11', 'KANHA', [openNov30Log], '2026-11-28', '2026-11-30', 0);
  assert.equal(summaryCheck.presentDays, 1);

  console.log('ALL WEB ATTENDANCE DOMAIN & SHEET TESTS PASSED');
}

runAttendanceDomainTests();
