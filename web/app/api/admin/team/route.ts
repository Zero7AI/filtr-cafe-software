import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';
import {
  buildGoogleSheetsAttendancePayload,
  buildLogId,
  buildMonthlySummary,
  calculateWorkedMinutes,
  computeMonthlyPayroll,
  DEFAULT_CHECKLIST_TASKS,
  normalizeStaffKey,
} from '@/lib/domain/attendance';
import {
  getIstDateKey,
  getIstMonthKey,
  parseIstDateAndTimeMs,
} from '@/lib/domain/ist';
import {
  AttendanceLog,
  ChecklistCompletion,
  ChecklistTask,
  StaffBonusRecord,
  StaffMemberProfile,
  StaffRosterMember,
  StoreGeofenceConfig,
} from '@/lib/domain/types';
import {
  cascadeMemberPolicyToLinkedDevices,
  fetchAllRegisteredDevices,
  getSupabaseAdmin,
  getSupabaseServerUrl,
  getSyncMetadata,
  getSyncMetadataJson,
  setSyncMetadata,
} from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function pushAttendanceToGoogleSheets(
  monthKey: string,
  todayKey: string,
  roster: StaffRosterMember[],
  monthLogs: AttendanceLog[]
): Promise<{ synced: boolean; message: string }> {
  const webhookUrl = ((await getSyncMetadata('google_sheets_webhook_url')) || '').trim();
  if (!webhookUrl) {
    return {
      synced: false,
      message: 'Google Sheets Webhook URL is not configured in Settings.',
    };
  }
  const payload = buildGoogleSheetsAttendancePayload(
    monthKey,
    todayKey,
    roster,
    monthLogs
  );
  const sep = webhookUrl.includes('?') ? '&' : '?';
  const res = await fetch(`${webhookUrl}${sep}action=syncAttendance`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok) {
    return { synced: false, message: `Sheets webhook returned HTTP ${res.status}` };
  }
  if (text.includes('"result":"error"') || text.includes('"result": "error"')) {
    return { synced: false, message: text };
  }
  return {
    synced: true,
    message: `Synced ${payload.punchRows.length} attendance rows to Google Sheets`,
  };
}

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const sp = request.nextUrl.searchParams;
    const todayKey = getIstDateKey();
    const dateKey = sp.get('date') || todayKey;
    const monthKey = sp.get('month') || dateKey.slice(0, 7) || getIstMonthKey();
    const dateMonthKey = dateKey.slice(0, 7);

    const [
      roster,
      monthLogs,
      dateMonthLogs,
      storeConfig,
      customTasks,
      completions,
      devices,
      profiles,
      webhookUrl,
    ] = await Promise.all([
      getSyncMetadataJson<StaffRosterMember[]>('attendance_staff_roster', []),
      getSyncMetadataJson<AttendanceLog[]>(`attendance_month_${monthKey}`, []),
      dateMonthKey !== monthKey
        ? getSyncMetadataJson<AttendanceLog[]>(`attendance_month_${dateMonthKey}`, [])
        : Promise.resolve(null as AttendanceLog[] | null),
      getSyncMetadataJson<StoreGeofenceConfig>('attendance_store_config', {
        latitude: 0,
        longitude: 0,
        radiusMeters: 100,
        storeLabel: 'FILTR Coffee',
        updatedAt: 0,
      }),
      getSyncMetadataJson<ChecklistTask[]>('checklist_custom_tasks', []),
      getSyncMetadataJson<ChecklistCompletion[]>(`checklist_state_${dateKey}`, []),
      fetchAllRegisteredDevices(),
      getSyncMetadataJson<Record<string, StaffMemberProfile>>('attendance_staff_profiles', {}),
      getSyncMetadata('google_sheets_webhook_url'),
    ]);

    const summaries = roster
      .filter((m) => m.orgRole !== 'ADMIN')
      .map((member) => {
        const monthlySummary = buildMonthlySummary(
          monthKey,
          member.name,
          monthLogs,
          member.joinedDateKey,
          todayKey,
          member.weeklyOffDayOfWeek
        );
        const dateSummary =
          dateMonthLogs !== null
            ? buildMonthlySummary(
                dateMonthKey,
                member.name,
                dateMonthLogs,
                member.joinedDateKey,
                todayKey,
                member.weeklyOffDayOfWeek
              )
            : monthlySummary;
        const profile =
          profiles?.[member.id] ||
          profiles?.[normalizeStaffKey(member.name)] ||
          null;
        const payroll = computeMonthlyPayroll(monthKey, monthlySummary, profile);
        const todayDay = dateSummary.days.find((d) => d.dateKey === dateKey);
        const linkedDevices = devices.filter(
          (d) =>
            d.linked_member_id === member.id ||
            (!d.linked_member_id &&
              normalizeStaffKey(d.operator_name) === normalizeStaffKey(member.name))
        );
        return {
          member,
          profile,
          payroll,
          monthlySummary,
          todayLog: todayDay?.log || null,
          todayStatus: todayDay?.status || 'ABSENT',
          linkedDevicesCount: linkedDevices.length,
        };
      });

    const allTasks: ChecklistTask[] = [
      ...DEFAULT_CHECKLIST_TASKS,
      ...customTasks.map((t) => ({ ...t, isDefault: false })),
    ];

    return NextResponse.json({
      todayKey,
      monthKey,
      dateKey,
      roster,
      profiles: profiles || {},
      summaries,
      monthLogs,
      storeConfig,
      checklistTasks: allTasks,
      checklistCompletions: completions,
      sheetsWebhookConfigured: Boolean(webhookUrl && webhookUrl.trim()),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load team data' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const action = String(body?.action || '');

    if (action === 'upsertRosterMember') {
      const m = body?.member as Partial<StaffRosterMember>;
      const cleanName = String(m?.name || '').trim();
      if (!cleanName) {
        return NextResponse.json({ error: 'Staff name required' }, { status: 400 });
      }
      const id = m?.id?.trim() || normalizeStaffKey(cleanName);
      const orgRole: 'STAFF' | 'ADMIN' = m?.orgRole === 'ADMIN' ? 'ADMIN' : 'STAFF';
      const updatedMember: StaffRosterMember = {
        id,
        name: cleanName,
        roleTitle: String(m?.roleTitle || 'Barista').trim() || 'Barista',
        shiftLabel: String(m?.shiftLabel || 'Full Day').trim() || 'Full Day',
        weeklyOffDayOfWeek: Number(m?.weeklyOffDayOfWeek || 0),
        joinedDateKey: String(m?.joinedDateKey || getIstDateKey()).trim(),
        isActive: m?.isActive !== false,
        updatedAt: Date.now(),
        colorHex: String(m?.colorHex || '').trim(),
        orgRole,
      };

      const roster = await getSyncMetadataJson<StaffRosterMember[]>(
        'attendance_staff_roster',
        []
      );
      const nextRoster = roster.some((r) => r.id === id)
        ? roster.map((r) => (r.id === id ? updatedMember : r))
        : [...roster, updatedMember];

      await setSyncMetadata('attendance_staff_roster', nextRoster);
      const cascaded = await cascadeMemberPolicyToLinkedDevices(updatedMember);
      return NextResponse.json({
        success: true,
        member: updatedMember,
        cascadedDevices: cascaded,
      });
    }

    if (action === 'adminAttendanceOverride') {
      const staffName = String(body?.staffName || '').trim();
      const dateKey = String(body?.dateKey || getIstDateKey()).trim();
      const mode = String(body?.mode || 'CHECK_IN').toUpperCase(); // PRESENT | CHECK_OUT | ON_DUTY | CHECK_IN | ABSENT | CLEAR
      const notes = String(body?.notes || '').trim();
      if (!staffName || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
        return NextResponse.json(
          { error: 'staffName and dateKey required' },
          { status: 400 }
        );
      }

      const monthKey = dateKey.slice(0, 7);
      const logs = await getSyncMetadataJson<AttendanceLog[]>(
        `attendance_month_${monthKey}`,
        []
      );
      const logId = buildLogId(dateKey, staffName);
      const now = Date.now();
      const existing = logs.find((l) => l.id === logId);

      const inHm = String(body?.checkInTimeHm || '').trim();
      const outHm = String(body?.checkOutTimeHm || '').trim();
      const overnightCheckOut = Boolean(body?.overnightCheckOut);

      let parsedInTs: number | null = null;
      if (inHm) {
        parsedInTs = parseIstDateAndTimeMs(dateKey, inHm, false);
        if (parsedInTs === null) {
          return NextResponse.json(
            { error: 'Invalid Check-In time format (use HH:mm or h:mm AM/PM)' },
            { status: 400 }
          );
        }
      } else if (Number(body?.checkInTimestamp || 0) > 0) {
        parsedInTs = Number(body.checkInTimestamp);
      }

      let parsedOutTs: number | null = null;
      if (outHm) {
        parsedOutTs = parseIstDateAndTimeMs(dateKey, outHm, overnightCheckOut);
        if (parsedOutTs === null) {
          return NextResponse.json(
            { error: 'Invalid Check-Out time format (use HH:mm or h:mm AM/PM)' },
            { status: 400 }
          );
        }
      } else if (Number(body?.checkOutTimestamp || 0) > 0) {
        parsedOutTs = Number(body.checkOutTimestamp);
      }

      let entry: AttendanceLog;
      if (mode === 'ABSENT' || mode === 'CLEAR') {
        // Tombstone with checkInTimestamp = 0 & newer updatedAt so mobile devices do not re-upload stale check-ins
        entry = {
          id: logId,
          dateKey,
          monthKey,
          staffName,
          deviceId: existing?.deviceId || 'web_admin',
          checkInTimestamp: 0,
          checkInLat: 0,
          checkInLng: 0,
          checkInDistanceMeters: 0,
          checkOutTimestamp: 0,
          checkOutLat: 0,
          checkOutLng: 0,
          checkOutDistanceMeters: 0,
          workedMinutes: 0,
          notes: notes || 'Marked Absent by Admin (Web)',
          updatedAt: now,
        };
      } else if (mode === 'CHECK_IN' || mode === 'ON_DUTY') {
        const startTs = parsedInTs || existing?.checkInTimestamp || now;
        entry = {
          id: logId,
          dateKey,
          monthKey,
          staffName,
          deviceId: existing?.deviceId || 'web_admin',
          checkInTimestamp: startTs,
          checkInLat: existing?.checkInLat || 0,
          checkInLng: existing?.checkInLng || 0,
          checkInDistanceMeters: existing?.checkInDistanceMeters || 0,
          checkOutTimestamp: 0,
          checkOutLat: 0,
          checkOutLng: 0,
          checkOutDistanceMeters: 0,
          workedMinutes: 0,
          notes: notes || 'Admin web override',
          updatedAt: now,
        };
      } else {
        const startTs = parsedInTs || existing?.checkInTimestamp || now;
        const rawEndTs = parsedOutTs || now;
        if (rawEndTs <= startTs) {
          return NextResponse.json(
            { error: 'Check-Out time must be after Check-In time (enable Overnight if past midnight).' },
            { status: 400 }
          );
        }
        entry = {
          id: logId,
          dateKey,
          monthKey,
          staffName,
          deviceId: existing?.deviceId || 'web_admin',
          checkInTimestamp: startTs,
          checkInLat: existing?.checkInLat || 0,
          checkInLng: existing?.checkInLng || 0,
          checkInDistanceMeters: existing?.checkInDistanceMeters || 0,
          checkOutTimestamp: rawEndTs,
          checkOutLat: existing?.checkOutLat || 0,
          checkOutLng: existing?.checkOutLng || 0,
          checkOutDistanceMeters: existing?.checkOutDistanceMeters || 0,
          workedMinutes: calculateWorkedMinutes(startTs, rawEndTs),
          notes: notes || 'Admin web override',
          updatedAt: now,
        };
      }

      const nextLogs = [...logs.filter((l) => l.id !== logId), entry];
      await setSyncMetadata(`attendance_month_${monthKey}`, nextLogs);
      const roster = await getSyncMetadataJson<StaffRosterMember[]>('attendance_staff_roster', []);
      void pushAttendanceToGoogleSheets(monthKey, getIstDateKey(), roster, nextLogs).catch(() => {});
      return NextResponse.json({ success: true, log: entry });
    }

    if (action === 'syncGoogleSheets') {
      const todayKey = getIstDateKey();
      const monthKey = String(body?.monthKey || getIstMonthKey()).trim();
      const [roster, monthLogs] = await Promise.all([
        getSyncMetadataJson<StaffRosterMember[]>('attendance_staff_roster', []),
        getSyncMetadataJson<AttendanceLog[]>(`attendance_month_${monthKey}`, []),
      ]);
      const result = await pushAttendanceToGoogleSheets(monthKey, todayKey, roster, monthLogs);
      if (!result.synced) {
        return NextResponse.json({ error: result.message }, { status: 400 });
      }
      return NextResponse.json({ success: true, message: result.message });
    }

    if (action === 'saveStoreConfig') {
      const cfg: StoreGeofenceConfig = {
        latitude: Number(body?.latitude || 0),
        longitude: Number(body?.longitude || 0),
        radiusMeters: Math.max(10, Number(body?.radiusMeters || 100)),
        storeLabel: String(body?.storeLabel || 'FILTR Coffee').trim() || 'FILTR Coffee',
        updatedAt: Date.now(),
      };
      await setSyncMetadata('attendance_store_config', cfg);
      return NextResponse.json({ success: true, storeConfig: cfg });
    }

    if (action === 'toggleChecklistCompletion') {
      const dateKey = String(body?.dateKey || getIstDateKey()).trim();
      const taskId = String(body?.taskId || '').trim();
      const isCompleted = Boolean(body?.isCompleted);
      const isOutOfStock = Boolean(body?.isOutOfStock);
      const completedBy =
        String(body?.completedBy || auth.session.operatorName || 'Admin').trim();

      if (!taskId) {
        return NextResponse.json({ error: 'taskId required' }, { status: 400 });
      }
      const completions = await getSyncMetadataJson<ChecklistCompletion[]>(
        `checklist_state_${dateKey}`,
        []
      );
      const now = Date.now();
      const updatedItem: ChecklistCompletion = {
        taskId,
        isCompleted,
        completedTimestamp: isCompleted ? now : 0,
        updatedAt: now,
        completedBy,
        isOutOfStock,
      };
      const next = [
        ...completions.filter((c) => c.taskId !== taskId),
        updatedItem,
      ];
      await setSyncMetadata(`checklist_state_${dateKey}`, next);
      return NextResponse.json({ success: true });
    }

    if (action === 'addCustomTask') {
      const title = String(body?.title || '').trim();
      if (!title) {
        return NextResponse.json({ error: 'Title required' }, { status: 400 });
      }
      const tasks = await getSyncMetadataJson<ChecklistTask[]>(
        'checklist_custom_tasks',
        []
      );
      const newTask: ChecklistTask = {
        id: `custom_task_${Date.now()}`,
        sectionId: String(body?.sectionId || '01_OPENING'),
        sectionName: String(
          body?.sectionName || '01. Opening & Daily Preparation'
        ),
        title,
        description: String(body?.description || '').trim(),
        isDefault: false,
        orderIndex: tasks.length + 100,
        isWeeklyMondayOnly: Boolean(body?.isWeeklyMondayOnly),
        createdAt: Date.now(),
      };
      await setSyncMetadata('checklist_custom_tasks', [...tasks, newTask]);
      return NextResponse.json({ success: true, task: newTask });
    }

    if (action === 'deleteCustomTask') {
      const taskId = String(body?.taskId || '').trim();
      const tasks = await getSyncMetadataJson<ChecklistTask[]>(
        'checklist_custom_tasks',
        []
      );
      await setSyncMetadata(
        'checklist_custom_tasks',
        tasks.filter((t) => t.id !== taskId)
      );
      return NextResponse.json({ success: true });
    }

    if (action === 'saveStaffProfile') {
      const staffId = String(body?.staffId || '').trim();
      if (!staffId) {
        return NextResponse.json({ error: 'staffId required' }, { status: 400 });
      }
      const profiles = await getSyncMetadataJson<Record<string, StaffMemberProfile>>(
        'attendance_staff_profiles',
        {}
      );
      const existing: StaffMemberProfile = profiles[staffId] || {
        staffId,
        monthlySalary: 0,
        phone: '',
        aadhaarLast4: '',
        aadhaarPhotoUrl: '',
        aadhaarPhotoFileName: '',
        personalNotes: '',
        bonuses: [],
        updatedAt: 0,
      };
      const updated: StaffMemberProfile = {
        ...existing,
        staffId,
        monthlySalary: Math.max(0, Number(body?.monthlySalary ?? existing.monthlySalary ?? 0)),
        phone: String(body?.phone ?? existing.phone ?? '').trim(),
        aadhaarLast4: String(body?.aadhaarLast4 ?? existing.aadhaarLast4 ?? '').trim().slice(0, 4),
        personalNotes: String(body?.personalNotes ?? existing.personalNotes ?? '').trim(),
        updatedAt: Date.now(),
      };
      const nextProfiles = { ...(profiles || {}), [staffId]: updated };
      await setSyncMetadata('attendance_staff_profiles', nextProfiles);
      return NextResponse.json({ success: true, profile: updated });
    }

    if (action === 'addStaffBonus') {
      const staffId = String(body?.staffId || '').trim();
      const amount = Math.max(0, Number(body?.amount || 0));
      const festivalName =
        String(body?.festivalName || body?.title || '').trim() || 'Festival Bonus';
      if (!staffId || amount <= 0) {
        return NextResponse.json({ error: 'staffId and positive bonus amount required' }, { status: 400 });
      }
      const profiles = await getSyncMetadataJson<Record<string, StaffMemberProfile>>(
        'attendance_staff_profiles',
        {}
      );
      const existing: StaffMemberProfile = profiles[staffId] || {
        staffId,
        monthlySalary: 0,
        phone: '',
        aadhaarLast4: '',
        aadhaarPhotoUrl: '',
        aadhaarPhotoFileName: '',
        personalNotes: '',
        bonuses: [],
        updatedAt: 0,
      };
      const bonus: StaffBonusRecord = {
        id: `bonus_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        dateKey: String(body?.dateKey || getIstDateKey()).trim(),
        festivalName,
        amount: Math.round(amount * 100) / 100,
        note: String(body?.note || body?.notes || '').trim(),
        createdAt: Date.now(),
      };
      const updated: StaffMemberProfile = {
        ...existing,
        bonuses: [bonus, ...(existing.bonuses || [])],
        updatedAt: Date.now(),
      };
      await setSyncMetadata('attendance_staff_profiles', { ...(profiles || {}), [staffId]: updated });
      return NextResponse.json({ success: true, profile: updated, bonus });
    }

    if (action === 'deleteStaffBonus') {
      const staffId = String(body?.staffId || '').trim();
      const bonusId = String(body?.bonusId || '').trim();
      if (!staffId || !bonusId) {
        return NextResponse.json({ error: 'staffId and bonusId required' }, { status: 400 });
      }
      const profiles = await getSyncMetadataJson<Record<string, StaffMemberProfile>>(
        'attendance_staff_profiles',
        {}
      );
      const existing = profiles[staffId];
      if (!existing) return NextResponse.json({ success: true });
      const updated: StaffMemberProfile = {
        ...existing,
        bonuses: (existing.bonuses || []).filter((b) => b.id !== bonusId),
        updatedAt: Date.now(),
      };
      await setSyncMetadata('attendance_staff_profiles', { ...(profiles || {}), [staffId]: updated });
      return NextResponse.json({ success: true, profile: updated });
    }

    if (action === 'uploadStaffAadhaar') {
      const staffId = String(body?.staffId || '').trim();
      const rawBase64 = String(body?.imageBase64 || '').trim();
      if (!staffId || !rawBase64) {
        return NextResponse.json({ error: 'staffId and imageBase64 required' }, { status: 400 });
      }
      const matchDataUrl = rawBase64.match(/^data:([^;]+);base64,(.+)$/);
      const mimeType = String(body?.mimeType || matchDataUrl?.[1] || 'image/jpeg').trim();
      const cleanBase64 = matchDataUrl ? matchDataUrl[2] : rawBase64;
      const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
      const safeStaff = staffId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileName = `staff_aadhaar_${safeStaff}_${Date.now()}.${ext}`;
      const buffer = Buffer.from(cleanBase64, 'base64');
      const supabase = getSupabaseAdmin();
      const { error: uploadErr } = await supabase.storage
        .from('receipt-stories')
        .upload(fileName, buffer, {
          contentType: mimeType,
          upsert: true,
        });
      if (uploadErr) {
        return NextResponse.json({ error: uploadErr.message }, { status: 500 });
      }
      const publicUrl = `${getSupabaseServerUrl().replace(/\/$/, '')}/storage/v1/object/public/receipt-stories/${encodeURIComponent(fileName)}`;
      const profiles = await getSyncMetadataJson<Record<string, StaffMemberProfile>>(
        'attendance_staff_profiles',
        {}
      );
      const existing: StaffMemberProfile = profiles[staffId] || {
        staffId,
        monthlySalary: 0,
        phone: '',
        aadhaarLast4: '',
        aadhaarPhotoUrl: '',
        aadhaarPhotoFileName: '',
        personalNotes: '',
        bonuses: [],
        updatedAt: 0,
      };
      const updated: StaffMemberProfile = {
        ...existing,
        aadhaarPhotoFileName: fileName,
        aadhaarPhotoUrl: publicUrl,
        updatedAt: Date.now(),
      };
      await setSyncMetadata('attendance_staff_profiles', { ...(profiles || {}), [staffId]: updated });
      return NextResponse.json({ success: true, profile: updated, publicUrl });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Team mutation failed' },
      { status: 500 }
    );
  }
}
