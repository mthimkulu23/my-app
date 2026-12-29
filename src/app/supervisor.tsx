import { useCallback, useEffect, useMemo, useState } from 'react';
import { router } from 'expo-router';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { GloIcon } from '@/components/glocom-icons';
import { GloColors } from '@/constants/theme';
import {
  fetchSupervisorOverview,
  supervisorAssignConversation,
  supervisorEndCall,
  supervisorRedirectCall,
  supervisorSetUserRole,
  type SupervisorCallRow,
  type SupervisorConversationRow,
  type SupervisorOverview,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useChatNotifications } from '@/lib/chat-notifications';

type SupTab = 'Live Calls' | 'Staff & Shifts' | 'Inquiries' | 'All Calls';

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '—';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export default function SupervisorScreen() {
  const { user, token } = useAuth();
  const { setSelectedConversationId } = useChatNotifications();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const desktop = width >= 900;

  const [tab, setTab] = useState<SupTab>('Live Calls');
  const [search, setSearch] = useState('');
  const [overview, setOverview] = useState<SupervisorOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  // Redirect modal state
  const [redirectCall, setRedirectCall] = useState<SupervisorCallRow | null>(null);
  const [redirectAgentId, setRedirectAgentId] = useState('');
  const [redirectNumber, setRedirectNumber] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Assign conversation modal state
  const [assignConv, setAssignConv] = useState<SupervisorConversationRow | null>(null);
  const [assignAgentId, setAssignAgentId] = useState('');
  const [assignQueue, setAssignQueue] = useState('');
  const [assignStatus, setAssignStatus] = useState<'waiting' | 'assigned' | 'closed'>('assigned');

  const notify = (msg: string) => {
    setBanner(msg);
    setTimeout(() => setBanner((cur) => (cur === msg ? '' : cur)), 3200);
  };

  const refresh = useCallback(async () => {
    if (!token || user?.role !== 'supervisor') {
      setLoading(false);
      return;
    }
    try {
      const data = await fetchSupervisorOverview(token);
      setOverview(data);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load supervisor overview.');
    } finally {
      setLoading(false);
    }
  }, [token, user?.role]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await refresh();
    };
    void run();
    const interval = setInterval(() => {
      void run();
    }, 5_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [refresh]);

  const term = search.trim().toLowerCase();

  const filteredActiveCalls = useMemo(() => {
    const list = overview?.activeCalls ?? [];
    if (!term) return list;
    return list.filter(
      (c) =>
        c.ownerName.toLowerCase().includes(term) ||
        c.to.toLowerCase().includes(term) ||
        c.from.toLowerCase().includes(term) ||
        c.status.toLowerCase().includes(term)
    );
  }, [overview?.activeCalls, term]);

  const filteredRecentCalls = useMemo(() => {
    const list = overview?.recentCalls ?? [];
    if (!term) return list;
    return list.filter(
      (c) =>
        c.ownerName.toLowerCase().includes(term) ||
        c.to.toLowerCase().includes(term) ||
        c.from.toLowerCase().includes(term) ||
        c.status.toLowerCase().includes(term)
    );
  }, [overview?.recentCalls, term]);

  const filteredAgents = useMemo(() => {
    const list = overview?.agents ?? [];
    if (!term) return list;
    return list.filter(
      (a) =>
        a.displayName.toLowerCase().includes(term) ||
        (a.agentId || '').toLowerCase().includes(term) ||
        a.email.toLowerCase().includes(term) ||
        a.role.toLowerCase().includes(term) ||
        a.joinedQueues.some((q) => q.toLowerCase().includes(term))
    );
  }, [overview?.agents, term]);

  const filteredConversations = useMemo(() => {
    const list = overview?.conversations ?? [];
    if (!term) return list;
    return list.filter(
      (c) =>
        (c.contactName || '').toLowerCase().includes(term) ||
        (c.contactAddress || '').toLowerCase().includes(term) ||
        (c.queueName || '').toLowerCase().includes(term) ||
        (c.assignedAgentName || '').toLowerCase().includes(term) ||
        (c.lastMessageText || '').toLowerCase().includes(term)
    );
  }, [overview?.conversations, term]);

  async function handleConfirmRedirect() {
    if (!token || !redirectCall) return;
    if (!redirectAgentId && !redirectNumber.trim()) {
      setError('Select an agent or enter a destination phone number.');
      return;
    }
    setBusyId(redirectCall.id);
    setError('');
    try {
      const res = await supervisorRedirectCall(
        redirectCall.id,
        {
          ...(redirectAgentId ? { targetAgentId: redirectAgentId } : {}),
          ...(redirectNumber.trim() ? { destination: redirectNumber.trim() } : {}),
        },
        token
      );
      setRedirectCall(null);
      setRedirectAgentId('');
      setRedirectNumber('');
      notify(`Call redirected to ${res.transferredTo}`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to redirect call.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleEndCall(call: SupervisorCallRow) {
    if (!token) return;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (!window.confirm(`End call with ${call.to} (Agent: ${call.ownerName})?`)) return;
    }
    setBusyId(call.id);
    setError('');
    try {
      await supervisorEndCall(call.id, token);
      notify(`Call with ${call.to} ended.`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to end call.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleRole(agentId: string, currentRole: 'agent' | 'supervisor', name: string) {
    if (!token) return;
    const nextRole = currentRole === 'supervisor' ? 'agent' : 'supervisor';
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (!window.confirm(`Change ${name}'s role to ${nextRole.toUpperCase()}?`)) return;
    }
    setBusyId(agentId);
    setError('');
    try {
      await supervisorSetUserRole(agentId, nextRole, token);
      notify(`${name} is now a ${nextRole}.`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update user role.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmAssign() {
    if (!token || !assignConv) return;
    setBusyId(assignConv.id);
    setError('');
    try {
      await supervisorAssignConversation(
        assignConv.id,
        {
          assignedAgentId: assignAgentId || null,
          queueName: assignQueue,
          status: assignStatus,
        },
        token
      );
      setAssignConv(null);
      notify('Inquiry assignment updated.');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update inquiry.');
    } finally {
      setBusyId(null);
    }
  }

  if (user?.role !== 'supervisor') {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={styles.deniedBox}>
          <GloIcon name="shield" size={44} color={GloColors.blue} />
          <Text style={styles.deniedTitle}>Supervisor Access Required</Text>
          <Text style={styles.deniedText}>
            This console is restricted to supervisors and administrators who monitor agents, redirect calls, and manage inquiries.
          </Text>
          <Pressable onPress={() => router.push('/')} style={styles.primaryBtn}>
            <Text style={styles.primaryBtnText}>Back to Agent Panel</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const summary = overview?.summary;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={[
          styles.page,
          !desktop && { paddingBottom: 76 + insets.bottom },
        ]}
        showsVerticalScrollIndicator={false}>
        {/* ── Header ── */}
        <View style={styles.topHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={styles.headerBadgeIcon}>
              <GloIcon name="shield" size={20} color="#FFFFFF" />
            </View>
            <View>
              <Text style={styles.headerTitle}>Supervisor Console</Text>
              <Text style={styles.headerSub}>
                Full visibility · Live call redirection · Staff &amp; shift monitoring
              </Text>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              void refresh();
            }}
            style={styles.refreshBtn}>
            <GloIcon name="refresh" size={14} color={GloColors.blue} />
            <Text style={styles.refreshBtnText}>Refresh</Text>
          </Pressable>
        </View>

        {!!banner && <Text style={styles.bannerSuccess}>{banner}</Text>}
        {!!error && <Text style={styles.bannerError}>{error}</Text>}

        {/* ── KPI Strip ── */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiCard}>
            <Text style={[styles.kpiValue, { color: GloColors.online }]}>
              {summary ? `${summary.agentsOnline}/${summary.totalAgents}` : '—'}
            </Text>
            <Text style={styles.kpiLabel}>Staff Online</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>{summary?.activeCalls ?? '—'}</Text>
            <Text style={styles.kpiLabel}>Active Calls</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>{summary?.callsToday ?? '—'}</Text>
            <Text style={styles.kpiLabel}>Calls Today</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={[styles.kpiValue, { color: GloColors.amber }]}>
              {summary?.openConversations ?? '—'}
            </Text>
            <Text style={styles.kpiLabel}>Open Inquiries</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>{summary?.queuesCount ?? '—'}</Text>
            <Text style={styles.kpiLabel}>Queues</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={[styles.kpiValue, { color: GloColors.success }]}>
              {summary?.activeShifts ?? '—'}
            </Text>
            <Text style={styles.kpiLabel}>Active Shifts</Text>
          </View>
        </View>

        {/* ── Pill Tabs ── */}
        <View style={styles.pillRow}>
          {(['Live Calls', 'Staff & Shifts', 'Inquiries', 'All Calls'] as SupTab[]).map((item) => {
            const active = tab === item;
            const count =
              item === 'Live Calls'
                ? summary?.activeCalls ?? 0
                : item === 'Staff & Shifts'
                ? summary?.totalAgents ?? 0
                : item === 'Inquiries'
                ? summary?.openConversations ?? 0
                : overview?.recentCalls.length ?? 0;
            return (
              <Pressable
                key={item}
                onPress={() => {
                  setTab(item);
                  setSearch('');
                }}
                style={[styles.pillTab, active && styles.pillTabActive]}>
                <Text style={[styles.pillTabText, active && styles.pillTabTextActive]}>
                  {item} ({count})
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* ── Redirect Call Inline Panel ── */}
        {redirectCall && (
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              Redirect Call: {redirectCall.to} (currently with {redirectCall.ownerName})
            </Text>
            <Text style={styles.modalHint}>
              Pick an agent to hand this call over to, or enter a phone number to redirect externally.
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              {(overview?.agents ?? []).map((ag) => (
                <Pressable
                  key={ag.id}
                  onPress={() => setRedirectAgentId((cur) => (cur === ag.id ? '' : ag.id))}
                  style={[styles.selectChip, redirectAgentId === ag.id && styles.selectChipActive]}>
                  <View
                    style={[
                      styles.dot,
                      { backgroundColor: ag.online ? GloColors.online : GloColors.offline },
                    ]}
                  />
                  <Text style={styles.selectChipText}>{ag.displayName}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <TextInput
              value={redirectNumber}
              onChangeText={setRedirectNumber}
              placeholder="Or enter external number (e.g. +27821234567)"
              placeholderTextColor="#9BA5AE"
              keyboardType="phone-pad"
              style={styles.modalInput}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => {
                  setRedirectCall(null);
                  setRedirectAgentId('');
                  setRedirectNumber('');
                }}
                style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={busyId === redirectCall.id}
                onPress={() => {
                  void handleConfirmRedirect();
                }}
                style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>
                  {busyId === redirectCall.id ? 'Redirecting…' : 'Confirm Redirect'}
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* ── Assign Inquiry Inline Panel ── */}
        {assignConv && (
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              Manage Inquiry:{' '}
              {assignConv.contactName || assignConv.contactAddress || 'Internal Chat'}
            </Text>
            <Text style={styles.modalLabel}>Assign Agent</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              <Pressable
                onPress={() => setAssignAgentId('')}
                style={[styles.selectChip, !assignAgentId && styles.selectChipActive]}>
                <Text style={styles.selectChipText}>Unassigned</Text>
              </Pressable>
              {(overview?.agents ?? []).map((ag) => (
                <Pressable
                  key={ag.id}
                  onPress={() => setAssignAgentId(ag.id)}
                  style={[styles.selectChip, assignAgentId === ag.id && styles.selectChipActive]}>
                  <View
                    style={[
                      styles.dot,
                      { backgroundColor: ag.online ? GloColors.online : GloColors.offline },
                    ]}
                  />
                  <Text style={styles.selectChipText}>{ag.displayName}</Text>
                </Pressable>
              ))}
            </ScrollView>

            <Text style={styles.modalLabel}>Queue</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
              <Pressable
                onPress={() => setAssignQueue('')}
                style={[styles.selectChip, !assignQueue && styles.selectChipActive]}>
                <Text style={styles.selectChipText}>None</Text>
              </Pressable>
              {(overview?.queues ?? []).map((q) => (
                <Pressable
                  key={q.id}
                  onPress={() => setAssignQueue(q.name)}
                  style={[styles.selectChip, assignQueue === q.name && styles.selectChipActive]}>
                  <Text style={styles.selectChipText}>{q.name}</Text>
                </Pressable>
              ))}
            </ScrollView>

            <Text style={styles.modalLabel}>Status</Text>
            <View style={styles.chipRow}>
              {(['waiting', 'assigned', 'closed'] as const).map((st) => (
                <Pressable
                  key={st}
                  onPress={() => setAssignStatus(st)}
                  style={[styles.selectChip, assignStatus === st && styles.selectChipActive]}>
                  <Text style={[styles.selectChipText, { textTransform: 'capitalize' }]}>{st}</Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.modalActions}>
              <Pressable onPress={() => setAssignConv(null)} style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={busyId === assignConv.id}
                onPress={() => {
                  void handleConfirmAssign();
                }}
                style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>
                  {busyId === assignConv.id ? 'Saving…' : 'Save Assignment'}
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* ── Main Table Card ── */}
        <View style={styles.tableCard}>
          <View style={styles.searchRow}>
            <GloIcon name="search" size={16} color="#9BA5AE" />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search…"
              placeholderTextColor="#B0B8C0"
              style={[styles.searchInput, Platform.OS === 'web' && ({ outlineStyle: 'none' } as never)]}
            />
          </View>

          {tab === 'Live Calls' && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ minWidth: '100%' }}>
              <View style={{ flex: 1, minWidth: 620 }}>
              <View style={styles.tableHeader}>
                <Text style={[styles.th, { flex: 1.2 }]}>Agent</Text>
                <Text style={[styles.th, { flex: 1.2 }]}>Number</Text>
                <Text style={[styles.th, { flex: 0.9 }]}>Status</Text>
                <Text style={[styles.th, { flex: 0.7 }]}>Mode</Text>
                <Text style={[styles.th, { flex: 1.3, borderRightWidth: 0 }]}>Actions</Text>
              </View>
              {loading && !overview ? (
                <Text style={styles.empty}>Loading active calls…</Text>
              ) : filteredActiveCalls.length === 0 ? (
                <Text style={styles.empty}>No active calls across the call center right now.</Text>
              ) : (
                filteredActiveCalls.map((call, idx) => (
                  <View key={call.id} style={[styles.tr, idx % 2 === 1 && styles.trZebra]}>
                    <Text numberOfLines={1} style={[styles.td, { flex: 1.2, fontWeight: '600' }]}>
                      {call.ownerName}
                    </Text>
                    <Text numberOfLines={1} style={[styles.td, { flex: 1.2 }]}>
                      {call.to}
                    </Text>
                    <Text style={[styles.td, { flex: 0.9, color: GloColors.blue, textTransform: 'capitalize' }]}>
                      {call.status}
                    </Text>
                    <Text style={[styles.td, { flex: 0.7, textTransform: 'uppercase', fontSize: 11 }]}>
                      {call.mode}
                    </Text>
                    <View style={[styles.tdRow, { flex: 1.3 }]}>
                      <Pressable
                        onPress={() => {
                          setRedirectCall(call);
                          setRedirectAgentId('');
                          setRedirectNumber('');
                        }}
                        style={styles.smallBlueBtn}>
                        <Text style={styles.smallBlueBtnText}>Redirect</Text>
                      </Pressable>
                      <Pressable
                        disabled={busyId === call.id}
                        onPress={() => {
                          void handleEndCall(call);
                        }}
                        style={styles.smallRedBtn}>
                        <Text style={styles.smallRedBtnText}>End</Text>
                      </Pressable>
                    </View>
                  </View>
                ))
              )}
              </View>
            </ScrollView>
          )}

          {tab === 'Staff & Shifts' && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ minWidth: '100%' }}>
              <View style={{ flex: 1, minWidth: 740 }}>
              <View style={styles.tableHeader}>
                <Text style={[styles.th, { flex: 1.3 }]}>Name</Text>
                <Text style={[styles.th, { flex: 0.7 }]}>Agent ID</Text>
                <Text style={[styles.th, { flex: 0.8 }]}>Role</Text>
                <Text style={[styles.th, { flex: 1.1 }]}>Queues</Text>
                <Text style={[styles.th, { flex: 0.5 }]}>Calls</Text>
                <Text style={[styles.th, { flex: 0.8 }]}>Shift</Text>
                <Text style={[styles.th, { flex: 1, borderRightWidth: 0 }]}>Manage</Text>
              </View>
              {filteredAgents.length === 0 ? (
                <Text style={styles.empty}>No staff found.</Text>
              ) : (
                filteredAgents.map((ag, idx) => (
                  <View key={ag.id} style={[styles.tr, idx % 2 === 1 && styles.trZebra]}>
                    <View style={[styles.tdRow, { flex: 1.3 }]}>
                      <View
                        style={[
                          styles.dot,
                          { backgroundColor: ag.online ? GloColors.online : GloColors.offline },
                        ]}
                      />
                      <View style={{ flex: 1 }}>
                        <Text numberOfLines={1} style={styles.cellBold}>
                          {ag.displayName}
                        </Text>
                        <Text numberOfLines={1} style={styles.cellSub}>
                          {ag.online ? 'Online' : 'Offline'}
                        </Text>
                      </View>
                    </View>
                    <Text style={[styles.td, { flex: 0.7, fontWeight: '600', color: GloColors.blueDark }]}>
                      {ag.agentId || '—'}
                    </Text>
                    <View style={[styles.tdWrap, { flex: 0.8 }]}>
                      <Text
                        style={[
                          styles.rolePill,
                          ag.role === 'supervisor' && styles.rolePillSupervisor,
                        ]}>
                        {ag.role === 'supervisor' ? 'Supervisor' : 'Agent'}
                      </Text>
                    </View>
                    <Text numberOfLines={1} style={[styles.td, { flex: 1.1, color: GloColors.textSecondary }]}>
                      {ag.joinedQueues.length ? ag.joinedQueues.join(', ') : '—'}
                    </Text>
                    <Text style={[styles.td, { flex: 0.5, fontWeight: '600' }]}>{ag.callsToday}</Text>
                    <Text style={[styles.td, { flex: 0.8, color: ag.activeShiftLoginAt ? GloColors.success : GloColors.textSecondary }]}>
                      {ag.activeShiftLoginAt ? `${ag.activeShiftMinutes}m active` : 'Off shift'}
                    </Text>
                    <View style={[styles.tdRow, { flex: 1 }]}>
                      {ag.id !== user.id && (
                        <Pressable
                          disabled={busyId === ag.id}
                          onPress={() => {
                            void handleToggleRole(ag.id, ag.role, ag.displayName);
                          }}
                          style={styles.smallBlueBtn}>
                          <Text style={styles.smallBlueBtnText}>
                            {ag.role === 'supervisor' ? 'Set Agent' : 'Make Sup.'}
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                ))
              )}

              <View style={styles.subHeader}>
                <Text style={styles.subHeaderText}>Attendance &amp; Shift Log</Text>
              </View>
              {(overview?.shifts ?? []).slice(0, 20).map((s, idx) => (
                <View key={s.id} style={[styles.tr, idx % 2 === 1 && styles.trZebra]}>
                  <Text style={[styles.td, { flex: 1.3, fontWeight: '600' }]}>{s.agentName}</Text>
                  <Text style={[styles.td, { flex: 1.4, color: GloColors.textSecondary }]}>
                    In: {new Date(s.loginAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </Text>
                  <Text style={[styles.td, { flex: 1.4, color: GloColors.textSecondary }]}>
                    {s.logoutAt
                      ? `Out: ${new Date(s.logoutAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
                      : 'Active now'}
                  </Text>
                  <Text
                    style={[
                      styles.td,
                      {
                        flex: 0.8,
                        fontWeight: '600',
                        color: s.status === 'active' ? GloColors.success : GloColors.textSecondary,
                      },
                    ]}>
                    {s.durationMinutes} min
                  </Text>
                </View>
              ))}
              </View>
            </ScrollView>
          )}

          {tab === 'Inquiries' && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ minWidth: '100%' }}>
              <View style={{ flex: 1, minWidth: 720 }}>
              <View style={styles.tableHeader}>
                <Text style={[styles.th, { flex: 1.2 }]}>Contact</Text>
                <Text style={[styles.th, { flex: 0.8 }]}>Channel</Text>
                <Text style={[styles.th, { flex: 1 }]}>Queue</Text>
                <Text style={[styles.th, { flex: 1 }]}>Assigned To</Text>
                <Text style={[styles.th, { flex: 0.8 }]}>Status</Text>
                <Text style={[styles.th, { flex: 1.2, borderRightWidth: 0 }]}>Actions</Text>
              </View>
              {filteredConversations.length === 0 ? (
                <Text style={styles.empty}>No conversations found.</Text>
              ) : (
                filteredConversations.map((c, idx) => (
                  <View key={c.id} style={[styles.tr, idx % 2 === 1 && styles.trZebra]}>
                    <View style={[styles.tdWrap, { flex: 1.2 }]}>
                      <Text numberOfLines={1} style={styles.cellBold}>
                        {c.channel === 'whatsapp'
                          ? c.contactName || c.contactAddress || 'WhatsApp Customer'
                          : c.participants.map((p) => p.displayName).join(', ') || 'Internal'}
                      </Text>
                      <Text numberOfLines={1} style={styles.cellSub}>
                        {c.lastMessageText || 'No messages'}
                      </Text>
                    </View>
                    <Text style={[styles.td, { flex: 0.8, textTransform: 'capitalize' }]}>
                      {c.channel}
                    </Text>
                    <Text numberOfLines={1} style={[styles.td, { flex: 1 }]}>
                      {c.queueName || '—'}
                    </Text>
                    <Text numberOfLines={1} style={[styles.td, { flex: 1 }]}>
                      {c.assignedAgentName || 'Unassigned'}
                    </Text>
                    <Text
                      style={[
                        styles.td,
                        {
                          flex: 0.8,
                          fontWeight: '600',
                          textTransform: 'capitalize',
                          color:
                            c.status === 'closed'
                              ? GloColors.textSecondary
                              : c.status === 'waiting'
                              ? GloColors.amber
                              : GloColors.blue,
                        },
                      ]}>
                      {c.status}
                    </Text>
                    <View style={[styles.tdRow, { flex: 1.2 }]}>
                      <Pressable
                        onPress={() => {
                          setAssignConv(c);
                          setAssignAgentId(c.assignedAgentId || '');
                          setAssignQueue(c.queueName || '');
                          setAssignStatus(c.status);
                        }}
                        style={styles.smallBlueBtn}>
                        <Text style={styles.smallBlueBtnText}>Assign</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          setSelectedConversationId(c.id);
                          router.push('/chats');
                        }}
                        style={styles.smallOutlineBtn}>
                        <Text style={styles.smallOutlineBtnText}>Open</Text>
                      </Pressable>
                    </View>
                  </View>
                ))
              )}
              </View>
            </ScrollView>
          )}

          {tab === 'All Calls' && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ minWidth: '100%' }}>
              <View style={{ flex: 1, minWidth: 680 }}>
              <View style={styles.tableHeader}>
                <Text style={[styles.th, { flex: 1.1 }]}>Agent</Text>
                <Text style={[styles.th, { flex: 1.1 }]}>To / From</Text>
                <Text style={[styles.th, { flex: 0.9 }]}>Status</Text>
                <Text style={[styles.th, { flex: 0.7 }]}>Duration</Text>
                <Text style={[styles.th, { flex: 1.2 }]}>Redirected</Text>
                <Text style={[styles.th, { flex: 1, borderRightWidth: 0 }]}>Time</Text>
              </View>
              {filteredRecentCalls.length === 0 ? (
                <Text style={styles.empty}>No call records yet.</Text>
              ) : (
                filteredRecentCalls.map((c, idx) => (
                  <View key={c.id} style={[styles.tr, idx % 2 === 1 && styles.trZebra]}>
                    <Text numberOfLines={1} style={[styles.td, { flex: 1.1, fontWeight: '600' }]}>
                      {c.ownerName}
                    </Text>
                    <Text numberOfLines={1} style={[styles.td, { flex: 1.1 }]}>
                      {c.direction === 'outbound' ? c.to : c.from}
                    </Text>
                    <Text style={[styles.td, { flex: 0.9, textTransform: 'capitalize' }]}>
                      {c.status.replace('-', ' ')}
                    </Text>
                    <Text style={[styles.td, { flex: 0.7 }]}>{formatDuration(c.durationSeconds)}</Text>
                    <Text numberOfLines={1} style={[styles.td, { flex: 1.2, color: GloColors.textSecondary }]}>
                      {c.transferredTo ? `→ ${c.transferredTo}` : '—'}
                    </Text>
                    <Text style={[styles.td, { flex: 1, color: GloColors.textSecondary, fontSize: 11.5 }]}>
                      {new Date(c.startedAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </Text>
                  </View>
                ))
              )}
              </View>
            </ScrollView>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: GloColors.white },
  page: { padding: 20, gap: 14, flexGrow: 1, backgroundColor: GloColors.white },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
  },
  headerBadgeIcon: {
    width: 38,
    height: 38,
    borderRadius: 8,
    backgroundColor: GloColors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: GloColors.text, fontSize: 20, fontWeight: '700' },
  headerSub: { color: GloColors.textSecondary, fontSize: 12 },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: GloColors.blue,
    backgroundColor: '#FFFFFF',
  },
  refreshBtnText: { color: GloColors.blue, fontSize: 12, fontWeight: '600' },
  bannerSuccess: {
    color: '#155724',
    backgroundColor: '#E6F4EA',
    borderWidth: 1,
    borderColor: '#B7DFC1',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    fontSize: 12.5,
  },
  bannerError: {
    color: '#B42318',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    fontSize: 12.5,
  },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: {
    flex: 1,
    minWidth: 118,
    borderWidth: 1,
    borderColor: GloColors.border,
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 10,
    backgroundColor: GloColors.surface,
    alignItems: 'center',
    gap: 3,
  },
  kpiValue: { color: GloColors.blue, fontSize: 22, fontWeight: '700' },
  kpiLabel: { color: GloColors.textSecondary, fontSize: 11, fontWeight: '600' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pillTab: {
    height: 34,
    paddingHorizontal: 16,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: GloColors.blue,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
  },
  pillTabActive: { backgroundColor: GloColors.blue },
  pillTabText: { color: GloColors.blue, fontSize: 12.5, fontWeight: '500' },
  pillTabTextActive: { color: '#FFFFFF', fontWeight: '600' },
  modalCard: {
    borderWidth: 1,
    borderColor: GloColors.blueBorder,
    backgroundColor: GloColors.bluePale,
    borderRadius: 8,
    padding: 14,
    gap: 10,
  },
  modalTitle: { color: GloColors.blueDark, fontSize: 14, fontWeight: '700' },
  modalHint: { color: GloColors.textSecondary, fontSize: 12 },
  modalLabel: { color: GloColors.text, fontSize: 12, fontWeight: '600' },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  selectChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 30,
    paddingHorizontal: 11,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: GloColors.border,
    backgroundColor: '#FFFFFF',
  },
  selectChipActive: { borderColor: GloColors.blue, backgroundColor: GloColors.blueSoft },
  selectChipText: { color: GloColors.text, fontSize: 12 },
  modalInput: {
    height: 36,
    borderWidth: 1,
    borderColor: GloColors.border,
    borderRadius: 4,
    paddingHorizontal: 10,
    backgroundColor: '#FFFFFF',
    color: GloColors.text,
    fontSize: 13,
  },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  primaryBtn: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 5,
    backgroundColor: GloColors.blue,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '600' },
  secondaryBtn: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: GloColors.border,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondaryBtnText: { color: GloColors.textSecondary, fontSize: 12.5, fontWeight: '600' },
  tableCard: {
    borderWidth: 1,
    borderColor: GloColors.border,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    minHeight: 380,
  },
  searchRow: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E5EBF0',
  },
  searchInput: { flex: 1, height: 32, color: GloColors.text, fontSize: 13 },
  tableHeader: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: GloColors.blueSoft,
    borderBottomWidth: 1,
    borderBottomColor: '#C5DCF2',
  },
  th: {
    paddingHorizontal: 12,
    color: GloColors.text,
    fontSize: 12.5,
    fontWeight: '600',
    borderRightWidth: 1,
    borderRightColor: '#C5DCF2',
    height: '100%',
    textAlignVertical: 'center',
    lineHeight: 34,
  },
  tr: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F5',
  },
  trZebra: { backgroundColor: GloColors.zebraRow },
  td: { paddingHorizontal: 12, paddingVertical: 8, color: GloColors.text, fontSize: 12.5, minWidth: 0 },
  tdWrap: { paddingHorizontal: 12, paddingVertical: 6, minWidth: 0 },
  tdRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, minWidth: 0 },
  cellBold: { color: GloColors.text, fontSize: 12.5, fontWeight: '600' },
  cellSub: { color: GloColors.textSecondary, fontSize: 11 },
  dot: { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },
  rolePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: '#EAEFF4',
    color: GloColors.textSecondary,
    fontSize: 10.5,
    fontWeight: '700',
  },
  rolePillSupervisor: {
    backgroundColor: GloColors.blueSoft,
    color: GloColors.blueDark,
  },
  smallBlueBtn: {
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 4,
    backgroundColor: GloColors.blue,
    justifyContent: 'center',
  },
  smallBlueBtnText: { color: '#FFFFFF', fontSize: 11, fontWeight: '600' },
  smallRedBtn: {
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 4,
    backgroundColor: GloColors.danger,
    justifyContent: 'center',
  },
  smallRedBtnText: { color: '#FFFFFF', fontSize: 11, fontWeight: '600' },
  smallOutlineBtn: {
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: GloColors.blue,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
  },
  smallOutlineBtnText: { color: GloColors.blue, fontSize: 11, fontWeight: '600' },
  subHeader: {
    backgroundColor: GloColors.blueSoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#C5DCF2',
    marginTop: 12,
  },
  subHeaderText: { color: GloColors.blueDark, fontSize: 12.5, fontWeight: '700' },
  empty: { color: GloColors.textSecondary, fontSize: 13, textAlign: 'center', paddingVertical: 28 },
  deniedBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12 },
  deniedTitle: { color: GloColors.text, fontSize: 18, fontWeight: '700' },
  deniedText: { maxWidth: 380, color: GloColors.textSecondary, fontSize: 13, textAlign: 'center', lineHeight: 20 },
});
