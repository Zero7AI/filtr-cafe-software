import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';
import { getIstDateKey, getIstMonthKey } from '@/lib/domain/ist';
import {
  AttendanceLog,
  StaffMemberProfile,
  StaffRosterMember,
} from '@/lib/domain/types';
import { buildAttendanceSheetXlsx } from '@/lib/domain/xlsx';
import { getSyncMetadataJson } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const rawMonth = request.nextUrl.searchParams.get('month') || getIstMonthKey();
    const monthKey = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : getIstMonthKey();
    const todayKey = getIstDateKey();

    const [roster, monthLogs, profiles] = await Promise.all([
      getSyncMetadataJson<StaffRosterMember[]>('attendance_staff_roster', []),
      getSyncMetadataJson<AttendanceLog[]>(`attendance_month_${monthKey}`, []),
      getSyncMetadataJson<Record<string, StaffMemberProfile>>('attendance_staff_profiles', {}),
    ]);

    const xlsxBytes = buildAttendanceSheetXlsx(
      monthKey,
      todayKey,
      roster,
      monthLogs,
      profiles || {}
    );

    return new NextResponse(Buffer.from(xlsxBytes), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="FILTR_Attendance_${monthKey}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Attendance export failed' },
      { status: 500 }
    );
  }
}
