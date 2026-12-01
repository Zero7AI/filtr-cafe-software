'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Input,
  Label,
  Skeleton,
  Switch,
  Table,
  Tabs,
  TextField,
} from '@heroui/react';
import {
  ArrowLeft,
  Award,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  FileCheck2,
  FileSpreadsheet,
  IndianRupee,
  MapPin,
  Plus,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import AdminModal from '@/components/admin/AdminModal';
import { useAdminContext } from '@/components/admin/AdminShell';
import KpiCard from '@/components/admin/KpiCard';
import { useToast } from '@/components/admin/ToastContext';
import {
  calculateWorkedMinutes,
  formatDayOfWeekShort,
  formatWorkedDuration,
  MonthlyAttendanceSummary,
  MonthlyPayrollSummary,
  resolveAttendanceSheetStatusLabel,
} from '@/lib/domain/attendance';
import {
  formatIstHm24,
  formatIstTime,
  getIstDateKey,
  getIstMonthKey,
} from '@/lib/domain/ist';
import { KDS_BARISTA_COLORS } from '@/lib/domain/kds';
import {
  AttendanceLog,
  ChecklistCompletion,
  ChecklistTask,
  StaffMemberProfile,
  StaffRosterMember,
  StoreGeofenceConfig,
} from '@/lib/domain/types';

interface TeamSummaryRow {
  member: StaffRosterMember;
  profile: StaffMemberProfile | null;
  payroll: MonthlyPayrollSummary;
  monthlySummary: MonthlyAttendanceSummary;
  todayLog: AttendanceLog | null;
  todayStatus: string;
  linkedDevicesCount: number;
}

export default function AdminTeamPage() {
  const { refreshTick } = useAdminContext();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<'ATTENDANCE' | 'ROSTER' | 'CHECKLIST'>('ATTENDANCE');
  const [todayKey, setTodayKey] = useState(getIstDateKey());
  const [monthKey, setMonthKey] = useState(getIstMonthKey());
  const [dateKey, setDateKey] = useState(getIstDateKey());
  const [summaries, setSummaries] = useState<TeamSummaryRow[]>([]);
  const [roster, setRoster] = useState<StaffRosterMember[]>([]);
  const [storeConfig, setStoreConfig] = useState<StoreGeofenceConfig>({
    latitude: 0,
    longitude: 0,
    radiusMeters: 100,
    storeLabel: 'FILTR Coffee',
    updatedAt: 0,
  });
  const [tasks, setTasks] = useState<ChecklistTask[]>([]);
  const [completions, setCompletions] = useState<ChecklistCompletion[]>([]);
  const [loading, setLoading] = useState(true);
  const [sheetsConfigured, setSheetsConfigured] = useState(false);
  const [syncingSheets, setSyncingSheets] = useState(false);
  const [showAllSheetDays, setShowAllSheetDays] = useState(true);

  const [memberModal, setMemberModal] = useState(false);
  const [editMember, setEditMember] = useState<Partial<StaffRosterMember>>({});
  const [newTaskTitle, setNewTaskTitle] = useState('');

  // Attendance Override / Time Editor Modal
  const [attEditModal, setAttEditModal] = useState(false);
  const [attEditStaff, setAttEditStaff] = useState('');
  const [attEditDate, setAttEditDate] = useState(getIstDateKey());
  const [attEditMode, setAttEditMode] = useState<'PRESENT' | 'ON_DUTY' | 'ABSENT'>('PRESENT');
  const [attEditInHm, setAttEditInHm] = useState('10:00');
  const [attEditOutHm, setAttEditOutHm] = useState('22:00');
  const [attEditOvernight, setAttEditOvernight] = useState(false);
  const [attEditNotes, setAttEditNotes] = useState('');
  const [savingAttEdit, setSavingAttEdit] = useState(false);

  // Staff Directory -> Employee Detail & Payroll / KYC / Festival Bonus
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const [salaryInput, setSalaryInput] = useState('');
  const [joiningInput, setJoiningInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [aadhaarLast4Input, setAadhaarLast4Input] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAadhaar, setUploadingAadhaar] = useState(false);

  const [bonusTitle, setBonusTitle] = useState('Diwali Festival Bonus');
  const [bonusAmount, setBonusAmount] = useState('');
  const [bonusDate, setBonusDate] = useState(getIstDateKey());
  const [bonusNotes, setBonusNotes] = useState('');
  const [savingBonus, setSavingBonus] = useState(false);

  const loadTeam = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/admin/team?month=${monthKey}&date=${dateKey}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const d = await res.json();
        if (d.todayKey) setTodayKey(d.todayKey);
        setSummaries(d.summaries || []);
        setRoster(d.roster || []);
        if (d.storeConfig) setStoreConfig(d.storeConfig);
        setTasks(d.checklistTasks || []);
        setCompletions(d.checklistCompletions || []);
        setSheetsConfigured(Boolean(d.sheetsWebhookConfigured));
      }
    } finally {
      setLoading(false);
    }
  }, [monthKey, dateKey]);

  useEffect(() => {
    loadTeam();
  }, [loadTeam, refreshTick]);

  const selectedSummary = useMemo(
    () => summaries.find((s) => s.member.id === selectedStaffId) || null,
    [summaries, selectedStaffId]
  );

  const openStaffDetail = (s: TeamSummaryRow) => {
    setSelectedStaffId(s.member.id);
    setSalaryInput(String(s.profile?.monthlySalary || ''));
    setJoiningInput(s.member.joinedDateKey || getIstDateKey());
    setPhoneInput(s.profile?.phone || '');
    setAadhaarLast4Input(s.profile?.aadhaarLast4 || '');
    setNotesInput(s.profile?.personalNotes || '');
  };

  const openAttendanceEditor = (
    staffName: string,
    dKey: string,
    existingLog?: AttendanceLog | null
  ) => {
    setAttEditStaff(staffName);
    setAttEditDate(dKey);
    if (existingLog && existingLog.checkInTimestamp > 0 && existingLog.checkOutTimestamp > 0) {
      setAttEditMode('PRESENT');
      setAttEditInHm(formatIstHm24(existingLog.checkInTimestamp) || '10:00');
      setAttEditOutHm(formatIstHm24(existingLog.checkOutTimestamp) || '22:00');
      setAttEditOvernight(getIstDateKey(existingLog.checkOutTimestamp) !== existingLog.dateKey);
    } else if (existingLog && existingLog.checkInTimestamp > 0) {
      setAttEditMode('ON_DUTY');
      setAttEditInHm(formatIstHm24(existingLog.checkInTimestamp) || '10:00');
      setAttEditOutHm('22:00');
      setAttEditOvernight(false);
    } else {
      setAttEditMode('PRESENT');
      setAttEditInHm('10:00');
      setAttEditOutHm('22:00');
      setAttEditOvernight(false);
    }
    setAttEditNotes(existingLog?.notes || '');
    setAttEditModal(true);
  };

  const saveAttendanceOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attEditStaff.trim() || !attEditDate.trim() || savingAttEdit) return;
    setSavingAttEdit(true);
    try {
      const res = await fetch('/api/admin/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'adminAttendanceOverride',
          staffName: attEditStaff,
          dateKey: attEditDate,
          mode: attEditMode,
          checkInTimeHm: attEditMode === 'ABSENT' ? '' : attEditInHm,
          checkOutTimeHm: attEditMode === 'PRESENT' ? attEditOutHm : '',
          overnightCheckOut: attEditOvernight,
          notes: attEditNotes.trim(),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        pushToast(`Updated ${attEditStaff} attendance for ${attEditDate}`, 'success');
        setAttEditModal(false);
        loadTeam();
      } else {
        pushToast(d.error || 'Failed to save attendance update', 'error');
      }
    } finally {
      setSavingAttEdit(false);
    }
  };

  const syncGoogleSheets = async () => {
    if (syncingSheets) return;
    setSyncingSheets(true);
    try {
      const res = await fetch('/api/admin/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'syncGoogleSheets', monthKey }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        pushToast(d.message || 'Synced Staff Attendance to Google Sheets', 'success');
      } else {
        pushToast(d.error || 'Google Sheets sync failed', 'error');
      }
    } finally {
      setSyncingSheets(false);
    }
  };

  const saveEmployeeDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSummary || savingProfile) return;
    setSavingProfile(true);
    try {
      const m = selectedSummary.member;
      const tasksReqs: Promise<Response>[] = [
        fetch('/api/admin/team', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'saveStaffProfile',
            staffId: m.id,
            monthlySalary: Math.max(0, Number(salaryInput || 0)),
            phone: phoneInput.trim(),
            aadhaarLast4: aadhaarLast4Input.trim().slice(0, 4),
            personalNotes: notesInput.trim(),
          }),
        }),
      ];
      if (joiningInput.trim() && joiningInput.trim() !== m.joinedDateKey) {
        tasksReqs.push(
          fetch('/api/admin/team', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'upsertRosterMember',
              member: { ...m, joinedDateKey: joiningInput.trim() },
            }),
          })
        );
      }
      const resps = await Promise.all(tasksReqs);
      if (resps.every((r) => r.ok)) {
        pushToast(`Saved salary & details for ${m.name}`, 'success');
        loadTeam();
      } else {
        pushToast('Failed to save some employee details', 'error');
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAadhaarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedSummary) return;
    setUploadingAadhaar(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/admin/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'uploadStaffAadhaar',
          staffId: selectedSummary.member.id,
          imageBase64: dataUrl,
          mimeType: file.type || 'image/jpeg',
        }),
      });
      if (res.ok) {
        pushToast(`Uploaded Aadhaar/ID photo for ${selectedSummary.member.name}`, 'success');
        loadTeam();
      } else {
        const d = await res.json().catch(() => ({}));
        pushToast(d.error || 'Aadhaar upload failed', 'error');
      }
    } finally {
      setUploadingAadhaar(false);
      e.target.value = '';
    }
  };

  const addBonusRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSummary || savingBonus) return;
    const amt = Number(bonusAmount || 0);
    if (!Number.isFinite(amt) || amt <= 0) {
      pushToast('Enter a positive bonus amount', 'error');
      return;
    }
    setSavingBonus(true);
    try {
      const res = await fetch('/api/admin/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'addStaffBonus',
          staffId: selectedSummary.member.id,
          title: bonusTitle.trim() || 'Festival Bonus',
          amount: amt,
          dateKey: bonusDate || getIstDateKey(),
          notes: bonusNotes.trim(),
        }),
      });
      if (res.ok) {
        pushToast(`Recorded ₹${amt} bonus for ${selectedSummary.member.name}`, 'success');
        setBonusAmount('');
        setBonusNotes('');
        loadTeam();
      } else {
        const d = await res.json().catch(() => ({}));
        pushToast(d.error || 'Failed to add bonus', 'error');
      }
    } finally {
      setSavingBonus(false);
    }
  };

  const deleteBonusRecord = async (bonusId: string) => {
    if (!selectedSummary) return;
    const res = await fetch('/api/admin/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'deleteStaffBonus',
        staffId: selectedSummary.member.id,
        bonusId,
      }),
    });
    if (res.ok) {
      pushToast('Removed bonus record', 'success');
      loadTeam();
    }
  };

  const saveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'upsertRosterMember', member: editMember }),
    });
    if (res.ok) {
      pushToast('Saved staff roster & cascaded device policy', 'success');
      setMemberModal(false);
      loadTeam();
    } else {
      pushToast('Failed to save member', 'error');
    }
  };

  const saveGeofence = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'saveStoreConfig', ...storeConfig }),
    });
    if (res.ok) {
      pushToast('Saved store geofence config', 'success');
    }
  };

  const toggleChecklist = async (
    taskId: string,
    nextDone: boolean,
    outOfStock: boolean
  ) => {
    const res = await fetch('/api/admin/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'toggleChecklistCompletion',
        dateKey,
        taskId,
        isCompleted: nextDone,
        isOutOfStock: outOfStock,
      }),
    });
    if (res.ok) loadTeam();
  };

  const addCustomTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    const res = await fetch('/api/admin/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'addCustomTask', title: newTaskTitle }),
    });
    if (res.ok) {
      setNewTaskTitle('');
      pushToast('Added custom checklist task', 'success');
      loadTeam();
    }
  };

  const deleteCustomTask = async (taskId: string) => {
    const res = await fetch('/api/admin/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'deleteCustomTask', taskId }),
    });
    if (res.ok) loadTeam();
  };

  const teamStats = useMemo(() => {
    const active = roster.filter((r) => r.isActive).length;
    const presentToday = summaries.filter(
      (s) => s.todayStatus === 'PRESENT' || s.todayStatus === 'ON_DUTY'
    ).length;
    const doneTasks = tasks.filter((t) =>
      completions.some((c) => c.taskId === t.id && c.isCompleted)
    ).length;
    const checklistPct = tasks.length > 0 ? Math.round((doneTasks / tasks.length) * 100) : 0;
    return { active, presentToday, doneTasks, checklistPct };
  }, [roster, summaries, tasks, completions]);

  const tasksBySection = useMemo(() => {
    const map = new Map<string, ChecklistTask[]>();
    for (const t of tasks) {
      const key = t.sectionName || 'General';
      const arr = map.get(key) || [];
      arr.push(t);
      map.set(key, arr);
    }
    return Array.from(map.entries());
  }, [tasks]);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label="Active Roster"
          value={`${teamStats.active} / ${roster.length}`}
          subtitle="Employees authorized on POS & KDS"
          icon={<Users className="h-4 w-4" />}
        />
        <KpiCard
          label={`Present / On Duty (${dateKey})`}
          value={String(teamStats.presentToday)}
          subtitle="Live staff check-in status (Staff Mode only)"
          badgeColor="success"
          icon={<Clock className="h-4 w-4" />}
        />
        <KpiCard
          label={`Store Checklist (${dateKey})`}
          value={`${teamStats.checklistPct}%`}
          subtitle={`${teamStats.doneTasks} of ${tasks.length} tasks done`}
          badgeColor={teamStats.checklistPct >= 80 ? 'success' : 'warning'}
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          selectedKey={tab}
          onSelectionChange={(k) => setTab(String(k) as typeof tab)}
          variant="secondary"
          className="w-auto"
        >
          <Tabs.ListContainer>
            <Tabs.List aria-label="Team and checklist sections">
              <Tabs.Tab id="ATTENDANCE" className="text-xs px-3.5">
                Staff Directory & Payroll
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="ROSTER" className="text-xs px-3.5">
                Staff Roster ({roster.length})
                <Tabs.Indicator />
              </Tabs.Tab>
              <Tabs.Tab id="CHECKLIST" className="text-xs px-3.5">
                Daily Checklist ({teamStats.doneTasks}/{tasks.length})
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            variant="secondary"
            value={dateKey}
            onChange={(e) => {
              setDateKey(e.target.value);
              setMonthKey(e.target.value.slice(0, 7));
            }}
            aria-label="Attendance and checklist date"
            className="text-xs h-9"
          />
          <a
            href={`/api/admin/team/export-xlsx?month=${monthKey}`}
            download={`FILTR_Attendance_${monthKey}.xlsx`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-secondary px-3 py-1.5 text-xs font-semibold hover:bg-surface-tertiary transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Attendance Sheet (.xlsx)</span>
          </a>
          {sheetsConfigured && (
            <Button
              size="sm"
              variant="outline"
              isDisabled={syncingSheets}
              onPress={syncGoogleSheets}
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-success" />
              <span>{syncingSheets ? 'Syncing Sheet...' : 'Sync Google Sheet'}</span>
            </Button>
          )}
          <Button
            size="sm"
            variant="primary"
            onPress={() => {
              setEditMember({
                name: '',
                roleTitle: 'Barista',
                shiftLabel: 'Full Day',
                weeklyOffDayOfWeek: 0,
                joinedDateKey: getIstDateKey(),
                isActive: true,
                colorHex: KDS_BARISTA_COLORS[0],
                orgRole: 'STAFF',
              });
              setMemberModal(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Staff</span>
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : tab === 'ATTENDANCE' ? (
        selectedSummary ? (
          <div className="space-y-5">
            {/* Back + Employee Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Button
                  size="sm"
                  variant="outline"
                  onPress={() => setSelectedStaffId(null)}
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>All Staff</span>
                </Button>
                <div className="flex items-center gap-2">
                  <span
                    className="h-3.5 w-3.5 rounded-full"
                    style={{ backgroundColor: selectedSummary.member.colorHex || '#f59e0b' }}
                  />
                  <div>
                    <h3 className="text-base font-bold leading-tight">
                      {selectedSummary.member.name}
                    </h3>
                    <p className="text-xs text-muted">
                      {selectedSummary.member.roleTitle} • {selectedSummary.member.shiftLabel} • Joined{' '}
                      {selectedSummary.member.joinedDateKey || '—'} • Off:{' '}
                      {formatDayOfWeekShort(selectedSummary.member.weeklyOffDayOfWeek)}
                    </p>
                  </div>
                </div>
              </div>
              <Chip
                size="sm"
                variant="soft"
                color={
                  selectedSummary.todayStatus === 'PRESENT' || selectedSummary.todayStatus === 'ON_DUTY'
                    ? 'success'
                    : selectedSummary.todayStatus === 'WEEKLY_OFF'
                      ? 'default'
                      : 'danger'
                }
              >
                Today: {selectedSummary.todayStatus}
                {selectedSummary.todayLog
                  ? ` (${formatIstTime(selectedSummary.todayLog.checkInTimestamp)}${selectedSummary.todayLog.checkOutTimestamp ? ` - ${formatIstTime(selectedSummary.todayLog.checkOutTimestamp)}` : ' On Duty'})`
                  : ''}
              </Chip>
            </div>

            {/* Daily-Divided Salary & Attendance KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Card className="border border-border/80">
                <Card.Content className="p-4">
                  <p className="text-[11px] font-medium text-muted">Per-Day Salary</p>
                  <p className="text-lg font-bold tabular-nums mt-0.5">
                    ₹{selectedSummary.payroll.perDaySalary.toLocaleString('en-IN')}/day
                  </p>
                  <p className="text-[11px] text-muted mt-0.5">
                    ₹{selectedSummary.payroll.monthlySalary.toLocaleString('en-IN')} ÷ {selectedSummary.payroll.daysInMonth} days
                  </p>
                </Card.Content>
              </Card>
              <Card className="border border-success/30 bg-success/5">
                <Card.Content className="p-4">
                  <p className="text-[11px] font-medium text-muted">Earned Till Date ({monthKey})</p>
                  <p className="text-lg font-bold text-success tabular-nums mt-0.5">
                    ₹{selectedSummary.payroll.earnedTillDate.toLocaleString('en-IN')}
                  </p>
                  <p className="text-[11px] text-muted mt-0.5">
                    {selectedSummary.monthlySummary.presentDays} present + {selectedSummary.payroll.weeklyOffDays} off ({selectedSummary.payroll.paidDaysTillDate} paid days)
                  </p>
                </Card.Content>
              </Card>
              <Card className="border border-danger/30 bg-danger/5">
                <Card.Content className="p-4">
                  <p className="text-[11px] font-medium text-muted">Leave Deduction</p>
                  <p className="text-lg font-bold text-danger tabular-nums mt-0.5">
                    −₹{selectedSummary.payroll.leaveDeductionAmount.toLocaleString('en-IN')}
                  </p>
                  <p className="text-[11px] text-muted mt-0.5">
                    {selectedSummary.payroll.leaveDays} leave day(s) • {selectedSummary.monthlySummary.attendancePercent}% attendance
                  </p>
                </Card.Content>
              </Card>
              <Card className="border border-accent/30 bg-accent/5">
                <Card.Content className="p-4">
                  <p className="text-[11px] font-medium text-muted">Net Payable (+Bonus)</p>
                  <p className="text-lg font-bold text-accent tabular-nums mt-0.5">
                    ₹{selectedSummary.payroll.netPayableTillDate.toLocaleString('en-IN')}
                  </p>
                  <p className="text-[11px] text-muted mt-0.5">
                    Month Bonus: ₹{selectedSummary.payroll.bonusThisMonth.toLocaleString('en-IN')} • Hours: {formatWorkedDuration(selectedSummary.monthlySummary.totalWorkedMinutes)}
                  </p>
                </Card.Content>
              </Card>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Salary, Joining Date & Personal Details Form */}
              <Card className="border border-border/80">
                <Card.Header className="px-5 pt-5 pb-2">
                  <Card.Title className="text-sm font-bold flex items-center gap-2">
                    <IndianRupee className="h-4 w-4 text-accent" />
                    Salary, Joining Date & Personal Details
                  </Card.Title>
                  <Card.Description className="text-xs">
                    Divides monthly salary by days in {monthKey} automatically as staff checks in
                  </Card.Description>
                </Card.Header>
                <Card.Content className="px-5 pb-5">
                  <form onSubmit={saveEmployeeDetails} className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs font-medium">Monthly Salary (₹)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="100"
                          variant="secondary"
                          value={salaryInput}
                          onChange={(e) => setSalaryInput(e.target.value)}
                          placeholder="e.g. 15000"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs font-medium">Joining Date</Label>
                        <Input
                          type="date"
                          variant="secondary"
                          value={joiningInput}
                          onChange={(e) => setJoiningInput(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs font-medium">Phone / Contact</Label>
                        <Input
                          type="text"
                          variant="secondary"
                          value={phoneInput}
                          onChange={(e) => setPhoneInput(e.target.value)}
                          placeholder="+91 ..."
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs font-medium">Aadhaar Last 4 Digits</Label>
                        <Input
                          type="text"
                          maxLength={4}
                          variant="secondary"
                          value={aadhaarLast4Input}
                          onChange={(e) => setAadhaarLast4Input(e.target.value)}
                          placeholder="e.g. 4821"
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-medium">Address / Personal Notes</Label>
                      <Input
                        type="text"
                        variant="secondary"
                        value={notesInput}
                        onChange={(e) => setNotesInput(e.target.value)}
                        placeholder="Emergency contact, address, shift notes..."
                      />
                    </div>
                    <Button type="submit" variant="primary" size="sm" isDisabled={savingProfile}>
                      {savingProfile ? 'Saving...' : 'Save Salary & Personal Details'}
                    </Button>
                  </form>
                </Card.Content>
              </Card>

              {/* Aadhaar Card Photo Upload & KYC Preview */}
              <Card className="border border-border/80">
                <Card.Header className="px-5 pt-5 pb-2">
                  <Card.Title className="text-sm font-bold flex items-center gap-2">
                    <FileCheck2 className="h-4 w-4 text-success" />
                    Aadhaar / ID Card Document
                  </Card.Title>
                  <Card.Description className="text-xs">
                    Upload & preview employee Aadhaar photo stored securely in Supabase
                  </Card.Description>
                </Card.Header>
                <Card.Content className="px-5 pb-5 space-y-3">
                  {selectedSummary.profile?.aadhaarPhotoUrl ? (
                    <a
                      href={selectedSummary.profile.aadhaarPhotoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="block rounded-xl overflow-hidden border border-border bg-surface-secondary"
                    >
                      <img
                        src={selectedSummary.profile.aadhaarPhotoUrl}
                        alt={`${selectedSummary.member.name} Aadhaar ID`}
                        className="w-full h-44 object-contain bg-black/5"
                      />
                    </a>
                  ) : (
                    <div className="h-44 rounded-xl border border-dashed border-border flex flex-col items-center justify-center text-xs text-muted">
                      <FileCheck2 className="h-8 w-8 mb-1.5 opacity-40" />
                      <span>No Aadhaar / ID photo uploaded yet</span>
                    </div>
                  )}

                  <label className="inline-flex items-center gap-2 cursor-pointer rounded-xl border border-border bg-surface-secondary px-3.5 py-2 text-xs font-semibold hover:bg-surface-tertiary transition-colors">
                    <Upload className="h-3.5 w-3.5 text-accent" />
                    <span>
                      {uploadingAadhaar
                        ? 'Uploading Aadhaar...'
                        : selectedSummary.profile?.aadhaarPhotoUrl
                          ? 'Replace Aadhaar Photo'
                          : 'Upload Aadhaar Photo'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingAadhaar}
                      onChange={handleAadhaarUpload}
                      className="hidden"
                    />
                  </label>
                </Card.Content>
              </Card>
            </div>

            {/* Festival Bonus Tracker */}
            <Card className="border border-border/80">
              <Card.Header className="flex flex-row items-center justify-between px-5 pt-5 pb-2">
                <div>
                  <Card.Title className="text-sm font-bold flex items-center gap-2">
                    <Award className="h-4 w-4 text-warning" />
                    Festival & Extra Bonus Record
                  </Card.Title>
                  <Card.Description className="text-xs">
                    Track every festival bonus paid (Diwali, Holi, Eid, etc.) • All-time total: ₹
                    {selectedSummary.payroll.totalBonusesAllTime.toLocaleString('en-IN')}
                  </Card.Description>
                </div>
              </Card.Header>
              <Card.Content className="px-5 pb-5 space-y-4">
                <form onSubmit={addBonusRecord} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                  <Input
                    type="text"
                    variant="secondary"
                    value={bonusTitle}
                    onChange={(e) => setBonusTitle(e.target.value)}
                    placeholder="Festival (e.g. Diwali Bonus)"
                    className="sm:col-span-2"
                  />
                  <Input
                    type="number"
                    min="1"
                    step="50"
                    variant="secondary"
                    value={bonusAmount}
                    onChange={(e) => setBonusAmount(e.target.value)}
                    placeholder="Amount ₹"
                  />
                  <Input
                    type="date"
                    variant="secondary"
                    value={bonusDate}
                    onChange={(e) => setBonusDate(e.target.value)}
                  />
                  <Button type="submit" variant="primary" size="sm" isDisabled={savingBonus}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>{savingBonus ? 'Adding...' : 'Add Bonus'}</span>
                  </Button>
                </form>

                {(selectedSummary.profile?.bonuses || []).length === 0 ? (
                  <p className="text-xs text-muted">No bonuses recorded for {selectedSummary.member.name} yet.</p>
                ) : (
                  <div className="divide-y divide-separator rounded-xl border border-separator">
                    {(selectedSummary.profile?.bonuses || []).map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-semibold">{b.festivalName}</p>
                          <p className="text-[11px] text-muted">
                            {b.dateKey}
                            {b.note ? ` • ${b.note}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-success tabular-nums">
                            +₹{b.amount.toLocaleString('en-IN')}
                          </span>
                          <Button
                            size="sm"
                            isIconOnly
                            variant="ghost"
                            className="text-danger"
                            onPress={() => deleteBonusRecord(b.id)}
                            aria-label="Delete bonus record"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card.Content>
            </Card>

            {/* Monthly Attendance Calendar Grid + Editable Register Sheet */}
            <Card className="border border-border/80">
              <Card.Header className="px-5 pt-5 pb-2 flex flex-row flex-wrap items-center justify-between gap-2">
                <div>
                  <Card.Title className="text-sm font-bold flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-accent" />
                    Monthly Roster Attendance Sheet ({monthKey})
                  </Card.Title>
                  <Card.Description className="text-xs">
                    P = Present • OD = On Duty • OFF = Weekly Off • L = Leave / Absent • Tap any date or row to set/correct IST login/logout times
                  </Card.Description>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onPress={() => setShowAllSheetDays((v) => !v)}
                >
                  {showAllSheetDays ? 'All Days' : 'Punches Only'}
                </Button>
              </Card.Header>
              <Card.Content className="px-5 pb-5 space-y-4">
                <div className="grid grid-cols-7 sm:grid-cols-11 gap-1.5">
                  {selectedSummary.monthlySummary.days.map((d) => {
                    const sheetStatus = resolveAttendanceSheetStatusLabel(
                      d.status,
                      d.dateKey,
                      d.log,
                      todayKey
                    );
                    const label =
                      sheetStatus === 'PRESENT'
                        ? 'P'
                        : sheetStatus === 'ON DUTY'
                          ? 'OD'
                          : sheetStatus === 'MISSED CHECK-OUT'
                            ? 'MO'
                            : sheetStatus === 'WEEKLY OFF'
                              ? 'OFF'
                              : sheetStatus === 'ABSENT'
                                ? 'L'
                                : sheetStatus === 'NOT JOINED'
                                  ? '—'
                                  : '·';
                    const cls =
                      sheetStatus === 'PRESENT'
                        ? 'border-success/40 bg-success/10 text-success'
                        : sheetStatus === 'ON DUTY'
                          ? 'border-accent/40 bg-accent/10 text-accent'
                          : sheetStatus === 'MISSED CHECK-OUT'
                            ? 'border-warning/40 bg-warning/10 text-warning'
                            : sheetStatus === 'WEEKLY OFF'
                              ? 'border-border bg-surface-secondary text-muted'
                              : sheetStatus === 'ABSENT'
                                ? 'border-danger/40 bg-danger/10 text-danger'
                                : 'border-border/40 text-muted/40';
                    const canClick = d.status !== 'UPCOMING';
                    return (
                      <button
                        key={d.dayOfMonth}
                        type="button"
                        disabled={!canClick}
                        onClick={() =>
                          canClick &&
                          openAttendanceEditor(selectedSummary.member.name, d.dateKey, d.log)
                        }
                        className={`rounded-lg border p-1.5 text-center transition-colors ${
                          canClick ? 'hover:ring-1 hover:ring-accent cursor-pointer' : 'cursor-default'
                        } ${cls}`}
                        title={`${d.dateKey}: ${sheetStatus}${d.log?.checkInTimestamp ? ` (In ${formatIstTime(d.log.checkInTimestamp)})` : ''}`}
                      >
                        <div className="text-[10px] font-mono opacity-80">{d.dayOfMonth}</div>
                        <div className="text-xs font-bold">{label}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Detailed Monthly Register Sheet */}
                <Table variant="secondary">
                  <Table.ScrollContainer>
                    <Table.Content aria-label="Employee monthly attendance sheet">
                      <Table.Header>
                        <Table.Column isRowHeader>Date (IST)</Table.Column>
                        <Table.Column>Status</Table.Column>
                        <Table.Column>Check-In (IST)</Table.Column>
                        <Table.Column>Check-Out (IST)</Table.Column>
                        <Table.Column>Worked</Table.Column>
                        <Table.Column>Notes</Table.Column>
                        <Table.Column className="text-right">Edit</Table.Column>
                      </Table.Header>
                      <Table.Body>
                        {[...selectedSummary.monthlySummary.days]
                          .reverse()
                          .filter((d) =>
                            showAllSheetDays
                              ? d.status !== 'UPCOMING' && d.status !== 'NOT_JOINED'
                              : Boolean(d.log)
                          )
                          .map((d) => {
                            const log = d.log;
                            const statusLabel = resolveAttendanceSheetStatusLabel(
                              d.status,
                              d.dateKey,
                              log,
                              todayKey
                            );
                            const workedMins =
                              log && log.checkOutTimestamp > 0
                                ? log.workedMinutes > 0
                                  ? log.workedMinutes
                                  : calculateWorkedMinutes(
                                      log.checkInTimestamp,
                                      log.checkOutTimestamp
                                    )
                                : 0;
                            return (
                              <Table.Row key={d.dateKey} id={d.dateKey}>
                                <Table.Cell className="font-mono text-xs font-semibold">
                                  {d.dateKey}
                                </Table.Cell>
                                <Table.Cell>
                                  <Chip
                                    size="sm"
                                    variant="soft"
                                    color={
                                      statusLabel === 'PRESENT' || statusLabel === 'ON DUTY'
                                        ? 'success'
                                        : statusLabel === 'MISSED CHECK-OUT'
                                          ? 'warning'
                                          : statusLabel === 'ABSENT'
                                            ? 'danger'
                                            : 'default'
                                    }
                                  >
                                    {statusLabel}
                                  </Chip>
                                </Table.Cell>
                                <Table.Cell className="text-xs tabular-nums">
                                  {log?.checkInTimestamp
                                    ? formatIstTime(log.checkInTimestamp)
                                    : '—'}
                                </Table.Cell>
                                <Table.Cell className="text-xs tabular-nums">
                                  {log?.checkOutTimestamp
                                    ? formatIstTime(log.checkOutTimestamp)
                                    : '—'}
                                </Table.Cell>
                                <Table.Cell className="text-xs font-semibold tabular-nums">
                                  {log && log.checkOutTimestamp > 0
                                    ? formatWorkedDuration(workedMins)
                                    : '—'}
                                </Table.Cell>
                                <Table.Cell className="text-xs text-muted max-w-[200px] truncate">
                                  {log?.notes || '—'}
                                </Table.Cell>
                                <Table.Cell className="text-right">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onPress={() =>
                                      openAttendanceEditor(
                                        selectedSummary.member.name,
                                        d.dateKey,
                                        log
                                      )
                                    }
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                    <span>Edit</span>
                                  </Button>
                                </Table.Cell>
                              </Table.Row>
                            );
                          })}
                      </Table.Body>
                    </Table.Content>
                  </Table.ScrollContainer>
                </Table>
              </Card.Content>
            </Card>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Daily Team Roster Attendance Sheet */}
            <Card className="border border-border/80">
              <Card.Header className="px-5 pt-4 pb-2 flex flex-row flex-wrap items-center justify-between gap-2">
                <div>
                  <Card.Title className="text-sm font-bold flex items-center gap-2">
                    <Clock className="h-4 w-4 text-accent" />
                    Roster Attendance Sheet — {dateKey}
                  </Card.Title>
                  <Card.Description className="text-xs">
                    Manual GPS Check-In / Check-Out log for active staff • Edit timings directly if a staff forgot to punch
                  </Card.Description>
                </div>
              </Card.Header>
              <Card.Content className="p-3">
                {summaries.length === 0 ? (
                  <p className="text-xs text-muted p-4">No active staff in Roster yet.</p>
                ) : (
                  <Table variant="secondary">
                    <Table.ScrollContainer>
                      <Table.Content aria-label="Daily roster attendance sheet">
                        <Table.Header>
                          <Table.Column isRowHeader>Staff Member</Table.Column>
                          <Table.Column>Status</Table.Column>
                          <Table.Column>Check-In (IST)</Table.Column>
                          <Table.Column>Check-Out (IST)</Table.Column>
                          <Table.Column>Worked</Table.Column>
                          <Table.Column>Notes</Table.Column>
                          <Table.Column className="text-right">Action</Table.Column>
                        </Table.Header>
                        <Table.Body>
                          {summaries.map((s) => {
                            const log = s.todayLog;
                            const statusLabel = resolveAttendanceSheetStatusLabel(
                              s.todayStatus,
                              dateKey,
                              log,
                              todayKey
                            );
                            const workedMins =
                              log && log.checkOutTimestamp > 0
                                ? log.workedMinutes > 0
                                  ? log.workedMinutes
                                  : calculateWorkedMinutes(
                                      log.checkInTimestamp,
                                      log.checkOutTimestamp
                                    )
                                : 0;
                            return (
                              <Table.Row key={s.member.id} id={s.member.id}>
                                <Table.Cell>
                                  <button
                                    type="button"
                                    onClick={() => openStaffDetail(s)}
                                    className="font-semibold text-left hover:underline flex items-center gap-2"
                                  >
                                    <span
                                      className="h-2.5 w-2.5 rounded-full shrink-0"
                                      style={{ backgroundColor: s.member.colorHex || '#f59e0b' }}
                                    />
                                    <span>{s.member.name}</span>
                                  </button>
                                </Table.Cell>
                                <Table.Cell>
                                  <Chip
                                    size="sm"
                                    variant="soft"
                                    color={
                                      statusLabel === 'PRESENT' || statusLabel === 'ON DUTY'
                                        ? 'success'
                                        : statusLabel === 'MISSED CHECK-OUT'
                                          ? 'warning'
                                          : statusLabel === 'ABSENT'
                                            ? 'danger'
                                            : 'default'
                                    }
                                  >
                                    {statusLabel}
                                  </Chip>
                                </Table.Cell>
                                <Table.Cell className="text-xs tabular-nums">
                                  {log?.checkInTimestamp
                                    ? formatIstTime(log.checkInTimestamp)
                                    : '—'}
                                </Table.Cell>
                                <Table.Cell className="text-xs tabular-nums">
                                  {log?.checkOutTimestamp
                                    ? formatIstTime(log.checkOutTimestamp)
                                    : '—'}
                                </Table.Cell>
                                <Table.Cell className="text-xs font-semibold tabular-nums">
                                  {log && log.checkOutTimestamp > 0
                                    ? formatWorkedDuration(workedMins)
                                    : statusLabel === 'ON DUTY'
                                      ? 'On Duty'
                                      : '—'}
                                </Table.Cell>
                                <Table.Cell className="text-xs text-muted max-w-[180px] truncate">
                                  {log?.notes || '—'}
                                </Table.Cell>
                                <Table.Cell className="text-right">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onPress={() =>
                                      openAttendanceEditor(s.member.name, dateKey, log)
                                    }
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                    <span>Edit Time</span>
                                  </Button>
                                </Table.Cell>
                              </Table.Row>
                            );
                          })}
                        </Table.Body>
                      </Table.Content>
                    </Table.ScrollContainer>
                  </Table>
                )}
              </Card.Content>
            </Card>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {summaries.map((s) => {
                const { member, monthlySummary, payroll, todayStatus } = s;
                return (
                  <Card
                    key={member.id}
                    className="border border-border/80 hover:border-accent/50 transition-colors cursor-pointer"
                  >
                    <button
                      type="button"
                      onClick={() => openStaffDetail(s)}
                      className="w-full text-left"
                    >
                    <Card.Content className="p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="h-3.5 w-3.5 rounded-full shrink-0"
                            style={{ backgroundColor: member.colorHex || '#f59e0b' }}
                          />
                          <div className="min-w-0">
                            <h4 className="text-sm font-bold truncate">{member.name}</h4>
                            <p className="text-xs text-muted truncate">
                              {member.roleTitle} • Joined {member.joinedDateKey || '—'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Chip
                            size="sm"
                            variant="soft"
                            color={
                              todayStatus === 'PRESENT' || todayStatus === 'ON_DUTY'
                                ? 'success'
                                : todayStatus === 'WEEKLY_OFF'
                                  ? 'default'
                                  : 'danger'
                            }
                          >
                            {todayStatus}
                          </Chip>
                          <ChevronRight className="h-4 w-4 text-muted" />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-center text-xs rounded-xl bg-surface-secondary p-2.5 tabular-nums">
                        <div>
                          <span className="text-[10px] text-muted block">Present / Leave</span>
                          <span className="font-bold">
                            <span className="text-success">{monthlySummary.presentDays}d</span> /{' '}
                            <span className="text-danger">{payroll.leaveDays}L</span>
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted block">Daily Rate</span>
                          <span className="font-bold">
                            ₹{Math.round(payroll.perDaySalary).toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted block">Earned + Bonus</span>
                          <span className="font-bold text-accent">
                            ₹{Math.round(payroll.netPayableTillDate).toLocaleString('en-IN')}
                          </span>
                        </div>
                      </div>
                    </Card.Content>
                  </button>
                </Card>
                );
              })}
            </div>
          </div>
        )
      ) : tab === 'ROSTER' ? (
        <div className="space-y-5">
          <Card className="border border-border/80">
          <Card.Content className="p-3">
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="Staff roster table">
                  <Table.Header>
                    <Table.Column isRowHeader>Staff Member</Table.Column>
                    <Table.Column>Title & Shift</Table.Column>
                    <Table.Column>Weekly Off</Table.Column>
                    <Table.Column>Org Role (RBAC)</Table.Column>
                    <Table.Column>Status</Table.Column>
                    <Table.Column className="text-right">Edit</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {roster.map((m) => (
                      <Table.Row key={m.id} id={m.id}>
                        <Table.Cell className="font-semibold">
                          <span
                            className="inline-block h-2.5 w-2.5 rounded-full mr-2"
                            style={{ backgroundColor: m.colorHex || '#f59e0b' }}
                          />
                          {m.name}
                        </Table.Cell>
                        <Table.Cell className="text-xs text-muted">
                          {m.roleTitle} • {m.shiftLabel}
                        </Table.Cell>
                        <Table.Cell className="text-xs">
                          {formatDayOfWeekShort(m.weeklyOffDayOfWeek)}
                        </Table.Cell>
                        <Table.Cell>
                          <Chip
                            size="sm"
                            variant="soft"
                            color={m.orgRole === 'ADMIN' ? 'accent' : 'default'}
                          >
                            {m.orgRole}
                          </Chip>
                        </Table.Cell>
                        <Table.Cell>
                          <Chip
                            size="sm"
                            variant="soft"
                            color={m.isActive ? 'success' : 'danger'}
                          >
                            {m.isActive ? 'ACTIVE' : 'OFFBOARDED'}
                          </Chip>
                        </Table.Cell>
                        <Table.Cell className="text-right">
                          <Button
                            size="sm"
                            variant="ghost"
                            onPress={() => {
                              setEditMember(m);
                              setMemberModal(true);
                            }}
                          >
                            Edit
                          </Button>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
          </Card.Content>
        </Card>

          <Card className="border border-border/80">
            <Card.Header className="px-5 pt-5 pb-2">
              <Card.Title className="text-sm font-bold flex items-center gap-2">
                <MapPin className="h-4 w-4 text-success" />
                Store Geofence Configuration
              </Card.Title>
              <Card.Description className="text-xs">
                Enforced for GPS Check-In / Check-Out on staff Android tablets
              </Card.Description>
            </Card.Header>
            <Card.Content className="px-5 pb-5">
              <form onSubmit={saveGeofence} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">Store Label</Label>
                    <Input
                      type="text"
                      variant="secondary"
                      fullWidth
                      value={storeConfig.storeLabel}
                      onChange={(e) =>
                        setStoreConfig({ ...storeConfig, storeLabel: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">Latitude</Label>
                    <Input
                      type="number"
                      step="0.000001"
                      variant="secondary"
                      fullWidth
                      value={String(storeConfig.latitude)}
                      onChange={(e) =>
                        setStoreConfig({ ...storeConfig, latitude: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">Longitude</Label>
                    <Input
                      type="number"
                      step="0.000001"
                      variant="secondary"
                      fullWidth
                      value={String(storeConfig.longitude)}
                      onChange={(e) =>
                        setStoreConfig({ ...storeConfig, longitude: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">Radius (meters)</Label>
                    <Input
                      type="number"
                      variant="secondary"
                      fullWidth
                      value={String(storeConfig.radiusMeters)}
                      onChange={(e) =>
                        setStoreConfig({ ...storeConfig, radiusMeters: Number(e.target.value) })
                      }
                    />
                  </div>
                </div>
                <Button type="submit" variant="primary" size="sm">
                  Save Geofence
                </Button>
              </form>
            </Card.Content>
          </Card>
        </div>
      ) : (
        <div className="space-y-4">
          <Card className="border border-border/80">
            <Card.Content className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold">
                  Daily Progress: {teamStats.doneTasks} / {tasks.length} ({teamStats.checklistPct}%)
                </span>
              </div>
              <div className="h-2 rounded-full bg-surface-tertiary overflow-hidden">
                <div
                  className="h-full rounded-full bg-success transition-all"
                  style={{ width: `${teamStats.checklistPct}%` }}
                />
              </div>

              <form onSubmit={addCustomTask} className="flex gap-2 pt-2">
                <Input
                  type="text"
                  variant="secondary"
                  fullWidth
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="Add custom daily checklist task..."
                  className="text-xs"
                />
                <Button type="submit" variant="primary" size="sm">
                  + Add Task
                </Button>
              </form>
            </Card.Content>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {tasksBySection.map(([sectionName, sectionTasks]) => (
              <Card key={sectionName} className="border border-border/80">
                <Card.Header className="px-5 pt-4 pb-2 border-b border-separator">
                  <Card.Title className="text-xs font-bold uppercase tracking-wider text-accent">
                    {sectionName}
                  </Card.Title>
                </Card.Header>
                <Card.Content className="p-4 space-y-2.5">
                  {sectionTasks.map((t) => {
                    const comp = completions.find((c) => c.taskId === t.id);
                    const done = Boolean(comp?.isCompleted);
                    return (
                      <div
                        key={t.id}
                        className="flex items-start justify-between gap-3 rounded-xl border border-separator bg-surface-secondary/40 p-3"
                      >
                        <Checkbox
                          isSelected={done}
                          onChange={(next) =>
                            toggleChecklist(t.id, next, Boolean(comp?.isOutOfStock))
                          }
                        >
                          <Checkbox.Control>
                            <Checkbox.Indicator />
                          </Checkbox.Control>
                          <Checkbox.Content>
                            <p className={`text-xs font-semibold ${done ? 'line-through text-muted' : ''}`}>
                              {t.title}
                            </p>
                            {comp?.completedBy ? (
                              <p className="text-[10px] text-muted">
                                Done by {comp.completedBy}
                              </p>
                            ) : null}
                          </Checkbox.Content>
                        </Checkbox>
                        {!t.isDefault && (
                          <Button
                            isIconOnly
                            size="sm"
                            variant="danger-soft"
                            onPress={() => deleteCustomTask(t.id)}
                            aria-label={`Delete task ${t.title}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </Card.Content>
              </Card>
            ))}
          </div>
        </div>
      )}

      <AdminModal
        isOpen={memberModal}
        onClose={() => setMemberModal(false)}
        title={editMember.id ? 'Edit Roster Member' : 'Add Staff Member'}
      >
        <form onSubmit={saveMember} className="space-y-3">
          <TextField
            value={editMember.name || ''}
            onChange={(v) => setEditMember({ ...editMember, name: v })}
            isRequired
            fullWidth
          >
            <Label className="text-xs font-medium">Full Name</Label>
            <Input variant="secondary" />
          </TextField>

          <div className="grid grid-cols-2 gap-3">
            <TextField
              value={editMember.roleTitle || 'Barista'}
              onChange={(v) => setEditMember({ ...editMember, roleTitle: v })}
              fullWidth
            >
              <Label className="text-xs font-medium">Role Title</Label>
              <Input variant="secondary" />
            </TextField>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Org Role (RBAC)</Label>
              <select
                value={editMember.orgRole || 'STAFF'}
                onChange={(e) =>
                  setEditMember({ ...editMember, orgRole: e.target.value as 'STAFF' | 'ADMIN' })
                }
                className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-foreground"
              >
                <option value="STAFF">STAFF (Locked to Staff Mode)</option>
                <option value="ADMIN">ADMIN</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-medium">Joining Date</Label>
              <Input
                type="date"
                variant="secondary"
                value={editMember.joinedDateKey || getIstDateKey()}
                onChange={(e) =>
                  setEditMember({ ...editMember, joinedDateKey: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">Weekly Off</Label>
              <select
                value={editMember.weeklyOffDayOfWeek ?? 0}
                onChange={(e) =>
                  setEditMember({ ...editMember, weeklyOffDayOfWeek: Number(e.target.value) })
                }
                className="w-full rounded-xl border border-border bg-surface-secondary px-3 py-2 text-xs text-foreground"
              >
                <option value={0}>None</option>
                {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                  <option key={d} value={d}>
                    {formatDayOfWeekShort(d)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-medium">KDS Color</Label>
            <div className="flex gap-1.5 pt-1">
              {KDS_BARISTA_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setEditMember({ ...editMember, colorHex: hex })}
                  style={{ backgroundColor: hex }}
                  aria-label={`Select color ${hex}`}
                  className={`h-6 w-6 rounded-full ${
                    editMember.colorHex === hex ? 'ring-2 ring-foreground ring-offset-2 ring-offset-surface' : ''
                  }`}
                />
              ))}
            </div>
          </div>

          <Switch
            isSelected={editMember.isActive !== false}
            onChange={(v) => setEditMember({ ...editMember, isActive: v })}
            size="sm"
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label className="text-xs font-medium">
                Active Employee (unchecking revokes linked devices)
              </Label>
            </Switch.Content>
          </Switch>

          <Button type="submit" variant="primary" fullWidth>
            Save Roster Member
          </Button>
        </form>
      </AdminModal>

      <AdminModal
        isOpen={attEditModal}
        onClose={() => setAttEditModal(false)}
        title={`Edit Attendance — ${attEditStaff}`}
      >
        <form onSubmit={saveAttendanceOverride} className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs font-medium">Date (IST)</Label>
            <Input
              type="date"
              variant="secondary"
              value={attEditDate}
              onChange={(e) => setAttEditDate(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-medium">Status</Label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'PRESENT', label: 'Present (In + Out)' },
                  { id: 'ON_DUTY', label: 'On Duty (In Only)' },
                  { id: 'ABSENT', label: 'Mark Absent' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAttEditMode(opt.id)}
                  className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors ${
                    attEditMode === opt.id
                      ? 'border-accent bg-accent text-white'
                      : 'border-border bg-surface-secondary text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {attEditMode !== 'ABSENT' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Check-In Time (IST)</Label>
                  <Input
                    type="time"
                    variant="secondary"
                    value={attEditInHm}
                    onChange={(e) => setAttEditInHm(e.target.value)}
                    required
                  />
                </div>
                {attEditMode === 'PRESENT' && (
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">Check-Out Time (IST)</Label>
                    <Input
                      type="time"
                      variant="secondary"
                      value={attEditOutHm}
                      onChange={(e) => setAttEditOutHm(e.target.value)}
                      required
                    />
                  </div>
                )}
              </div>

              {attEditMode === 'PRESENT' && (
                <Switch
                  isSelected={attEditOvernight}
                  onChange={setAttEditOvernight}
                  size="sm"
                >
                  <Switch.Content>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    <Label className="text-xs font-medium">
                      Overnight Check-Out (+1 day past midnight)
                    </Label>
                  </Switch.Content>
                </Switch>
              )}
            </>
          )}

          <div className="space-y-1">
            <Label className="text-xs font-medium">Reason / Admin Note</Label>
            <Input
              type="text"
              variant="secondary"
              value={attEditNotes}
              onChange={(e) => setAttEditNotes(e.target.value)}
              placeholder="e.g. Forgot Check-Out at closing"
            />
          </div>

          <Button type="submit" variant="primary" fullWidth isDisabled={savingAttEdit}>
            {savingAttEdit ? 'Saving...' : 'Save Attendance Entry'}
          </Button>
        </form>
      </AdminModal>
    </div>
  );
}
