import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { useQueues } from '@/hooks/use-queues';
import {
  createAgentNote,
  deleteAgentNote,
  fetchAgentNotes,
  fetchDashboardOverview,
  type AgentNoteItem,
  type DashboardOverview,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';

type DashTab = 'Agents' | 'Queues' | 'My Performance' | 'Notes';

const CHART_COLORS = ['#3B82F6', '#25D366', '#F2A922', '#8B5CF6', '#EC4899'];

function formatMinutes(minutes: number): string {
  if (!minutes || minutes <= 0) return '';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours < 24) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

function formatSeconds(sec: number): string {
  if (!sec || sec <= 0) return '0';
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

export default function DashboardScreen() {
  const { user, token } = useAuth();
  const { toggleQueue } = useQueues();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const desktop = width >= 960;

  const [tab, setTab] = useState<DashTab>('Agents');
  const [search, setSearch] = useState('');
  const [sortAsc, setSortAsc] = useState(true);
  const [data, setData] = useState<DashboardOverview | null>(null);
  const [notes, setNotes] = useState<AgentNoteItem[]>([]);
  const [noteText, setNoteText] = useState('');
  const [noteVisibility, setNoteVisibility] = useState<'team' | 'personal'>('team');
  const [savingNote, setSavingNote] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const [dash, noteList] = await Promise.all([
        fetchDashboardOverview(token),
        fetchAgentNotes(token),
      ]);
      setData(dash);
      setNotes(noteList);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    }
  }, [token]);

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

  const filteredAgents = useMemo(() => {
    const list = data?.agents ?? [];
    const filtered = !term
      ? list
      : list.filter(
          (a) =>
            a.displayName.toLowerCase().includes(term) ||
            (a.agentId || '').toLowerCase().includes(term)
        );
    return [...filtered].sort((a, b) =>
      sortAsc ? a.displayName.localeCompare(b.displayName) : b.displayName.localeCompare(a.displayName)
    );
  }, [data?.agents, term, sortAsc]);

  const filteredQueues = useMemo(() => {
    const list = data?.queues ?? [];
    if (!term) return list;
    return list.filter(
      (q) => q.name.toLowerCase().includes(term) || q.strategy.toLowerCase().includes(term)
    );
  }, [data?.queues, term]);

  const filteredNotes = useMemo(() => {
    if (!term) return notes;
    return notes.filter(
      (n) => n.text.toLowerCase().includes(term) || n.authorName.toLowerCase().includes(term)
    );
  }, [notes, term]);

  async function handleSaveNote() {
    const text = noteText.trim();
    if (!token || !text || savingNote) return;
    setSavingNote(true);
    setError('');
    try {
      const created = await createAgentNote({ text, visibility: noteVisibility }, token);
      setNotes((cur) => [created, ...cur]);
      setNoteText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save note.');
    } finally {
      setSavingNote(false);
    }
  }

  async function handleDeleteNote(noteId: string) {
    if (!token) return;
    try {
      await deleteAgentNote(noteId, token);
      setNotes((cur) => cur.filter((n) => n.id !== noteId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete note.');
    }
  }

  const perf = data?.myPerformance;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={[
          styles.page,
          !desktop && { paddingBottom: 76 + insets.bottom },
        ]}
        showsVerticalScrollIndicator={false}>
        {/* ── Top Pill Tabs + Search ── */}
        <View style={styles.topRow}>
          <View style={styles.pillRow}>
            {(['Agents', 'Queues', 'My Performance', 'Notes'] as DashTab[]).map((item) => {
              const active = tab === item;
              return (
                <Pressable
                  key={item}
                  onPress={() => setTab(item)}
                  style={[styles.pillTab, active && styles.pillTabActive]}>
                  <Text style={[styles.pillTabText, active && styles.pillTabTextActive]}>
                    {item === 'Notes' ? `Agent Notes (${notes.length})` : item}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.searchPill}>
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search"
              placeholderTextColor="#9BA5AE"
              style={[styles.searchInput, Platform.OS === 'web' && ({ outlineStyle: 'none' } as never)]}
            />
            <GloIcon name="search" size={16} color="#9BA5AE" />
          </View>
        </View>

        {!!error && <Text style={styles.errorBanner}>{error}</Text>}

        {/* ══════════════ AGENTS TAB (Screenshot 1) ══════════════ */}
        {tab === 'Agents' && (
          <View style={styles.tableCard}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ minWidth: '100%' }}>
              <View style={{ flex: 1, minWidth: 880 }}>
                {/* Grouped Header */}
                <View style={styles.groupHeaderRow}>
                  <View style={[styles.groupCell, { flex: 2.3 }]}>
                    <Text style={styles.groupText}>Agent details</Text>
                    <Text style={styles.infoCircle}>i</Text>
                  </View>
                  <View style={[styles.groupCell, { flex: 2.0 }]}>
                    <Text style={styles.groupText}>Agent state</Text>
                    <Text style={styles.infoCircle}>i</Text>
                  </View>
                  <View style={[styles.groupCell, { flex: 3.6, borderRightWidth: 0 }]}>
                    <Text style={styles.groupText}>Active conversations</Text>
                    <Text style={styles.infoCircle}>i</Text>
                  </View>
                </View>

                {/* Sub-column Headers */}
                <View style={styles.subHeaderRow}>
                  <Pressable onPress={() => setSortAsc((v) => !v)} style={[styles.subCell, { flex: 1.5 }]}>
                    <Text style={styles.subHeaderText}>Name {sortAsc ? '↑↓' : '↓↑'}</Text>
                  </Pressable>
                  <View style={[styles.subCell, { flex: 0.8 }]}>
                    <Text style={styles.subHeaderText}>Channels</Text>
                  </View>
                  <View style={[styles.subCell, { flex: 1.0 }]}>
                    <Text style={styles.subHeaderText}>State</Text>
                  </View>
                  <View style={[styles.subCell, { flex: 1.0 }]}>
                    <Text style={styles.subHeaderText}>Time in state</Text>
                  </View>
                  <View style={[styles.subCell, { flex: 0.6 }]}>
                    <Text style={styles.subHeaderText}>Calls</Text>
                  </View>
                  <View style={[styles.subCell, { flex: 0.7 }]}>
                    <Text style={styles.subHeaderText}>Live chat</Text>
                  </View>
                  <View style={[styles.subCell, { flex: 0.8 }]}>
                    <Text style={styles.subHeaderText}>Messaging</Text>
                  </View>
                  <View style={[styles.subCell, { flex: 0.7 }]}>
                    <Text style={styles.subHeaderText}>Emails</Text>
                  </View>
                  <View style={[styles.subCell, { flex: 0.8, borderRightWidth: 0 }]}>
                    <Text style={styles.subHeaderText}>Workload</Text>
                  </View>
                </View>

                {/* Rows */}
                {filteredAgents.length === 0 ? (
                  <Text style={styles.emptyText}>No agents found.</Text>
                ) : (
                  filteredAgents.map((ag, idx) => (
                    <View key={ag.id} style={[styles.row, idx % 2 === 1 && styles.rowZebra]}>
                      <View style={[styles.cell, { flex: 1.5 }]}>
                        <Text numberOfLines={1} style={styles.cellText}>
                          {ag.displayName} {ag.agentId ? `(${ag.agentId})` : ''}
                        </Text>
                      </View>
                      <View style={[styles.cellRow, { flex: 0.8 }]}>
                        <GloIcon name="phoneHandset" size={14} color={GloColors.blue} />
                        <Text style={{ color: GloColors.online, fontSize: 13 }}>💬</Text>
                      </View>
                      <View style={[styles.cellRow, { flex: 1.0 }]}>
                        <View
                          style={[
                            styles.dot,
                            { backgroundColor: ag.online ? GloColors.online : GloColors.offline },
                          ]}
                        />
                        <Text style={styles.cellText}>{ag.online ? 'Logged in' : 'Logged out'}</Text>
                      </View>
                      <View style={[styles.cell, { flex: 1.0, alignItems: 'flex-end' }]}>
                        <Text style={styles.cellText}>
                          {ag.online ? formatMinutes(ag.stateMinutes) : ''}
                        </Text>
                      </View>
                      <View style={[styles.cell, { flex: 0.6, alignItems: 'flex-end' }]}>
                        <Text style={styles.cellText}>{ag.callsCount}</Text>
                      </View>
                      <View style={[styles.cell, { flex: 0.7, alignItems: 'flex-end' }]}>
                        <Text style={styles.cellText}>
                          {ag.liveChatCount}/{ag.liveChatLimit}
                        </Text>
                      </View>
                      <View style={[styles.cellRow, { flex: 0.8, justifyContent: 'flex-end' }]}>
                        {ag.messagingCount > 0 && <View style={styles.redMiniDot} />}
                        <Text style={styles.cellText}>
                          {ag.messagingCount}/{ag.messagingLimit}
                        </Text>
                      </View>
                      <View style={[styles.cell, { flex: 0.7, alignItems: 'flex-end' }]}>
                        <Text style={styles.cellText}>
                          {ag.emailCount}/{ag.emailLimit}
                        </Text>
                      </View>
                      <View style={[styles.cell, { flex: 0.8, alignItems: 'flex-end' }]}>
                        <Text style={styles.cellText}>
                          {ag.workloadPct}% ({ag.activeUnits}/{ag.totalCapacity})
                        </Text>
                      </View>
                    </View>
                  ))
                )}
              </View>
            </ScrollView>
          </View>
        )}

        {/* ══════════════ QUEUES TAB ══════════════ */}
        {tab === 'Queues' && (
          <View style={styles.tableCard}>
            <View style={styles.subHeaderRow}>
              <View style={[styles.subCell, { flex: 1.5 }]}>
                <Text style={styles.subHeaderText}>Queue Name</Text>
              </View>
              <View style={[styles.subCell, { flex: 1 }]}>
                <Text style={styles.subHeaderText}>Strategy</Text>
              </View>
              <View style={[styles.subCell, { flex: 0.7 }]}>
                <Text style={styles.subHeaderText}>Logged In</Text>
              </View>
              <View style={[styles.subCell, { flex: 0.7 }]}>
                <Text style={styles.subHeaderText}>Waiting</Text>
              </View>
              <View style={[styles.subCell, { flex: 0.9, borderRightWidth: 0 }]}>
                <Text style={styles.subHeaderText}>Status</Text>
              </View>
            </View>
            {filteredQueues.length === 0 ? (
              <Text style={styles.emptyText}>No queues created yet. Create queues in the Calls → Queues tab.</Text>
            ) : (
              filteredQueues.map((q, idx) => (
                <Pressable
                  key={q.id}
                  onPress={() => {
                    void toggleQueue(q.id).then(refresh);
                  }}
                  style={[styles.row, idx % 2 === 1 && styles.rowZebra]}>
                  <View style={[styles.cellRow, { flex: 1.5 }]}>
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: q.joined ? GloColors.online : GloColors.offline },
                      ]}
                    />
                    <Text style={styles.cellText}>{q.name}</Text>
                  </View>
                  <View style={[styles.cell, { flex: 1 }]}>
                    <Text style={styles.cellText}>{q.strategy}</Text>
                  </View>
                  <View style={[styles.cell, { flex: 0.7 }]}>
                    <Text style={styles.cellText}>{q.loggedInCount}</Text>
                  </View>
                  <View style={[styles.cell, { flex: 0.7 }]}>
                    <Text style={styles.cellText}>{q.waitingCount}</Text>
                  </View>
                  <View style={[styles.cell, { flex: 0.9 }]}>
                    <Text style={{ color: q.joined ? GloColors.success : GloColors.textSecondary, fontWeight: '600', fontSize: 12.5 }}>
                      {q.joined ? 'Logged In' : 'Logged Out'}
                    </Text>
                  </View>
                </Pressable>
              ))
            )}
          </View>
        )}

        {/* ══════════════ MY PERFORMANCE TAB (Screenshot 2) ══════════════ */}
        {tab === 'My Performance' && (
          <View style={styles.perfWrap}>
            {/* Row 1 */}
            <View style={styles.perfRow}>
              {/* My Workload Gauge */}
              <View style={[styles.perfCard, { flex: 1, minWidth: 210 }]}>
                <View style={styles.perfCardHeader}>
                  <Text style={styles.perfCardTitle}>My Workload</Text>
                </View>
                <View style={styles.gaugeBody}>
                  <View style={styles.gaugeArc}>
                    <View
                      style={[
                        styles.gaugeFill,
                        {
                          borderColor:
                            (perf?.workloadPct ?? 0) > 75
                              ? GloColors.danger
                              : (perf?.workloadPct ?? 0) > 0
                              ? GloColors.blue
                              : '#D0D3D6',
                        },
                      ]}
                    />
                    <Text style={styles.gaugeValue}>{perf?.workloadPct ?? 0}%</Text>
                  </View>
                </View>
              </View>

              {/* My Capacity by Channel */}
              <View style={[styles.perfCard, { flex: 1.8, minWidth: 260 }]}>
                <View style={styles.perfCardHeader}>
                  <Text style={styles.perfCardTitle}>My Capacity by Channel</Text>
                </View>
                <View style={styles.capBody}>
                  {[
                    { label: 'Calls', val: perf?.capacityByChannel.calls ?? 0, max: 5 },
                    { label: 'Live Chat', val: perf?.capacityByChannel.liveChat ?? 0, max: 3 },
                    { label: 'Messaging', val: perf?.capacityByChannel.messaging ?? 0, max: 5 },
                    { label: 'Email', val: perf?.capacityByChannel.email ?? 0, max: 10 },
                  ].map((ch) => (
                    <View key={ch.label} style={styles.capRow}>
                      <Text style={styles.capLabel}>{ch.label}</Text>
                      <View style={styles.capTrack}>
                        <View
                          style={[
                            styles.capFill,
                            { width: `${Math.min(100, (ch.val / ch.max) * 100)}%` as `${number}%` },
                          ]}
                        />
                      </View>
                      <Text style={styles.capCount}>{ch.val}</Text>
                    </View>
                  ))}
                </View>
              </View>

              {/* Conversations (carried over/today) */}
              <View style={[styles.perfCard, { flex: 1, minWidth: 190 }]}>
                <View style={[styles.perfCardHeader, { backgroundColor: '#EEF2FF' }]}>
                  <Text style={styles.perfCardTitle}>Conversations (carried over/today)</Text>
                </View>
                <View style={styles.bigNumBody}>
                  <Text style={styles.bigNumText}>
                    {perf?.carriedOver ?? 0} / {perf?.todayConversations ?? 0}
                  </Text>
                </View>
              </View>

              {/* Conversations closed */}
              <View style={[styles.perfCard, { flex: 1, minWidth: 170 }]}>
                <View style={[styles.perfCardHeader, { backgroundColor: '#FDECEC' }]}>
                  <Text style={styles.perfCardTitle}>Conversations closed</Text>
                </View>
                <View style={styles.bigNumBody}>
                  <Text style={styles.bigNumText}>{perf?.closedToday ?? 0}</Text>
                </View>
              </View>
            </View>

            {/* Row 2 */}
            <View style={styles.perfRow}>
              {/* Conversations by Queues */}
              <View style={[styles.perfCard, { flex: 1.3, minWidth: 250 }]}>
                <View style={styles.perfCardHeader}>
                  <Text style={styles.perfCardTitle}>Conversations by Queues</Text>
                </View>
                <View style={styles.donutBody}>
                  {perf && perf.byQueue.length > 0 ? (
                    <>
                      <View style={[styles.donutRing, { borderColor: CHART_COLORS[0] }]}>
                        <Text style={styles.donutTotal}>
                          {perf.byQueue.reduce((s, q) => s + q.count, 0)}
                        </Text>
                      </View>
                      <View style={styles.legendRow}>
                        {perf.byQueue.map((q, i) => (
                          <View key={q.label} style={styles.legendItem}>
                            <View style={[styles.dot, { backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }]} />
                            <Text style={styles.legendText}>
                              {q.label} ({q.count})
                            </Text>
                          </View>
                        ))}
                      </View>
                    </>
                  ) : (
                    <>
                      <View style={[styles.donutRing, { borderColor: '#DCE3E8' }]}>
                        <Text style={styles.donutTotal}>0</Text>
                      </View>
                      <Text style={styles.legendEmpty}>No queue conversations today</Text>
                    </>
                  )}
                </View>
              </View>

              {/* Conversations by channels */}
              <View style={[styles.perfCard, { flex: 1.3, minWidth: 250 }]}>
                <View style={styles.perfCardHeader}>
                  <Text style={styles.perfCardTitle}>Conversations by channels</Text>
                </View>
                <View style={styles.donutBody}>
                  {perf && perf.byChannel.length > 0 ? (
                    <>
                      <View style={[styles.donutRing, { borderColor: '#3B82F6' }]}>
                        <Text style={styles.donutTotal}>
                          {perf.byChannel.reduce((s, c) => s + c.count, 0)}
                        </Text>
                      </View>
                      <View style={styles.legendRow}>
                        {perf.byChannel.map((c, i) => (
                          <View key={c.label} style={styles.legendItem}>
                            <View style={[styles.dot, { backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }]} />
                            <Text style={styles.legendText}>
                              {c.label} ({c.count})
                            </Text>
                          </View>
                        ))}
                      </View>
                    </>
                  ) : (
                    <>
                      <View style={[styles.donutRing, { borderColor: '#DCE3E8' }]}>
                        <Text style={styles.donutTotal}>0</Text>
                      </View>
                      <Text style={styles.legendEmpty}>No channel activity today</Text>
                    </>
                  )}
                </View>
              </View>

              {/* Right stacked KPI & Assigned lists */}
              <View style={{ flex: 1.3, gap: 12, minWidth: 280 }}>
                <View style={styles.perfRow}>
                  <View style={[styles.perfCard, { flex: 1 }]}>
                    <View style={[styles.perfCardHeader, { backgroundColor: '#FCECF6' }]}>
                      <Text style={styles.perfCardTitle}>Speed of Answer</Text>
                      <Text style={styles.perfCardSub}>(Average)</Text>
                    </View>
                    <View style={styles.bigNumBodySmall}>
                      <Text style={styles.bigNumText}>{formatSeconds(perf?.avgSpeedSeconds ?? 0)}</Text>
                    </View>
                  </View>
                  <View style={[styles.perfCard, { flex: 1 }]}>
                    <View style={[styles.perfCardHeader, { backgroundColor: '#ECF7EC' }]}>
                      <Text style={styles.perfCardTitle}>Handling Time</Text>
                      <Text style={styles.perfCardSub}>(Average)</Text>
                    </View>
                    <View style={styles.bigNumBodySmall}>
                      <Text style={styles.bigNumText}>{formatSeconds(perf?.avgHandleSeconds ?? 0)}</Text>
                    </View>
                  </View>
                </View>

                <View style={styles.perfRow}>
                  <View style={[styles.perfCard, { flex: 1 }]}>
                    <View style={styles.perfCardHeader}>
                      <Text style={styles.perfCardTitle}>Assigned Queues</Text>
                    </View>
                    <View style={styles.assignedList}>
                      {perf && perf.assignedQueues.length > 0 ? (
                        perf.assignedQueues.map((qName, idx) => (
                          <Text
                            key={qName}
                            style={[styles.assignedItem, idx % 2 === 1 && styles.assignedItemZebra]}>
                            {qName}
                          </Text>
                        ))
                      ) : (
                        <Text style={styles.assignedEmpty}>No assigned queues</Text>
                      )}
                    </View>
                    <Text style={styles.totalFooter}>
                      Total: <Text style={styles.totalNum}>{perf?.assignedQueues.length ?? 0}</Text>
                    </Text>
                  </View>

                  <View style={[styles.perfCard, { flex: 1 }]}>
                    <View style={styles.perfCardHeader}>
                      <Text style={styles.perfCardTitle}>Assigned Channels</Text>
                    </View>
                    <View style={styles.assignedList}>
                      {(perf?.assignedChannels ?? ['Voice', 'WhatsApp']).map((ch, idx) => (
                        <Text
                          key={ch}
                          style={[styles.assignedItem, idx % 2 === 1 && styles.assignedItemZebra]}>
                          {ch}
                        </Text>
                      ))}
                    </View>
                    <Text style={styles.totalFooter}>
                      Total: <Text style={styles.totalNum}>{perf?.assignedChannels.length ?? 2}</Text>
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </View>
        )}

        {/* ══════════════ AGENT NOTES TAB ══════════════ */}
        {tab === 'Notes' && (
          <View style={styles.notesWrap}>
            <View style={styles.noteComposerCard}>
              <Text style={styles.noteComposerTitle}>Add Agent / Shift Note</Text>
              <TextInput
                value={noteText}
                onChangeText={setNoteText}
                placeholder="Write a handoff note, callback reminder, or team update…"
                placeholderTextColor="#9BA5AE"
                multiline
                style={[styles.noteInput, Platform.OS === 'web' && ({ outlineStyle: 'none' } as never)]}
              />
              <View style={styles.noteControls}>
                <View style={styles.visRow}>
                  <Pressable
                    onPress={() => setNoteVisibility('team')}
                    style={[styles.visChip, noteVisibility === 'team' && styles.visChipActive]}>
                    <Text style={[styles.visText, noteVisibility === 'team' && styles.visTextActive]}>
                      Team Note (Shared)
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setNoteVisibility('personal')}
                    style={[styles.visChip, noteVisibility === 'personal' && styles.visChipActive]}>
                    <Text style={[styles.visText, noteVisibility === 'personal' && styles.visTextActive]}>
                      Personal Note
                    </Text>
                  </Pressable>
                </View>
                <Pressable
                  disabled={!noteText.trim() || savingNote}
                  onPress={() => {
                    void handleSaveNote();
                  }}
                  style={[styles.saveNoteBtn, (!noteText.trim() || savingNote) && { opacity: 0.45 }]}>
                  <Text style={styles.saveNoteBtnText}>{savingNote ? 'Saving…' : 'Save Note'}</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.tableCard}>
              <View style={styles.subHeaderRow}>
                <View style={[styles.subCell, { flex: 1, borderRightWidth: 0 }]}>
                  <Text style={styles.subHeaderText}>Saved Notes ({filteredNotes.length})</Text>
                </View>
              </View>
              {filteredNotes.length === 0 ? (
                <Text style={styles.emptyText}>No notes yet.</Text>
              ) : (
                filteredNotes.map((note, idx) => {
                  const canDelete = note.authorId === user?.id || user?.role === 'supervisor';
                  return (
                    <View key={note.id} style={[styles.noteRow, idx % 2 === 1 && styles.rowZebra]}>
                      <View style={{ flex: 1, gap: 4 }}>
                        <View style={styles.noteMetaRow}>
                          <Text style={styles.noteAuthor}>{note.authorName}</Text>
                          <Text
                            style={[
                              styles.noteBadge,
                              note.visibility === 'personal' && styles.noteBadgePersonal,
                            ]}>
                            {note.visibility === 'personal' ? 'Personal' : 'Team'}
                          </Text>
                          <Text style={styles.noteTime}>
                            {new Date(note.createdAt).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </Text>
                        </View>
                        <Text style={styles.noteBody}>{note.text}</Text>
                      </View>
                      {canDelete && (
                        <Pressable
                          onPress={() => {
                            void handleDeleteNote(note.id);
                          }}
                          style={styles.deleteNoteBtn}>
                          <Text style={styles.deleteNoteText}>Delete</Text>
                        </Pressable>
                      )}
                    </View>
                  );
                })
              )}
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#FFFFFF' },
  page: { padding: 18, gap: 16, flexGrow: 1, backgroundColor: '#FFFFFF' },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
  },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pillTab: {
    minWidth: 112,
    height: 36,
    paddingHorizontal: 18,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: GloColors.blue,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillTabActive: { backgroundColor: GloColors.blue },
  pillTabText: { color: GloColors.blue, fontSize: 13.5, fontWeight: '500' },
  pillTabTextActive: { color: '#FFFFFF', fontWeight: '600' },
  searchPill: {
    width: 210,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: '#D6DCE2',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    backgroundColor: '#FFFFFF',
  },
  searchInput: { flex: 1, fontSize: 13, color: GloColors.text, height: 30 },
  errorBanner: {
    backgroundColor: '#FEF2F2',
    color: '#B42318',
    padding: 10,
    borderRadius: 6,
    fontSize: 12.5,
  },

  /* ── Agents Table ── */
  tableCard: {
    borderWidth: 1,
    borderColor: '#E1E6EC',
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  groupHeaderRow: {
    height: 36,
    flexDirection: 'row',
    backgroundColor: GloColors.blueSoft,
    borderBottomWidth: 1,
    borderBottomColor: '#C5DCF2',
  },
  groupCell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRightWidth: 1,
    borderRightColor: '#C5DCF2',
  },
  groupText: { color: GloColors.blue, fontSize: 12.5, fontStyle: 'italic' },
  infoCircle: {
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: GloColors.blue,
    color: GloColors.blue,
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 13,
  },
  subHeaderRow: {
    height: 36,
    flexDirection: 'row',
    backgroundColor: '#F3F7FB',
    borderBottomWidth: 1,
    borderBottomColor: '#DDE5EE',
  },
  subCell: {
    paddingHorizontal: 12,
    justifyContent: 'center',
    borderRightWidth: 1,
    borderRightColor: '#DDE5EE',
  },
  subHeaderText: { color: '#2B343B', fontSize: 12.5, fontWeight: '600' },
  row: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F4F7',
  },
  rowZebra: { backgroundColor: '#F8FAFC' },
  cell: { paddingHorizontal: 12, justifyContent: 'center' },
  cellRow: { paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6 },
  cellText: { color: '#2B343B', fontSize: 13 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  redMiniDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#E55353' },
  emptyText: { color: GloColors.textSecondary, fontSize: 13, textAlign: 'center', padding: 28 },

  /* ── My Performance Cards ── */
  perfWrap: { gap: 14 },
  perfRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  perfCard: {
    borderWidth: 1,
    borderColor: '#DCE3EA',
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  perfCardHeader: {
    backgroundColor: '#EDF4F8',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E3EAF0',
  },
  perfCardTitle: { color: '#2B343B', fontSize: 13.5, fontWeight: '600' },
  perfCardSub: { color: GloColors.textSecondary, fontSize: 11 },
  gaugeBody: { padding: 18, alignItems: 'center', justifyContent: 'center', minHeight: 115 },
  gaugeArc: {
    width: 140,
    height: 74,
    alignItems: 'center',
    justifyContent: 'flex-end',
    position: 'relative',
    overflow: 'hidden',
  },
  gaugeFill: {
    position: 'absolute',
    top: 4,
    width: 132,
    height: 132,
    borderRadius: 66,
    borderWidth: 14,
  },
  gaugeValue: { color: '#2B343B', fontSize: 22, fontWeight: '700', marginBottom: 4 },
  capBody: { padding: 14, gap: 8, justifyContent: 'center', minHeight: 115 },
  capRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  capLabel: { width: 70, color: GloColors.textSecondary, fontSize: 11.5 },
  capTrack: { flex: 1, height: 10, backgroundColor: '#EEF2F6', borderRadius: 5, overflow: 'hidden' },
  capFill: { height: '100%', backgroundColor: GloColors.blue, borderRadius: 5 },
  capCount: { width: 20, textAlign: 'right', color: GloColors.text, fontSize: 12, fontWeight: '600' },
  bigNumBody: { minHeight: 115, alignItems: 'center', justifyContent: 'center', padding: 16 },
  bigNumBodySmall: { minHeight: 82, alignItems: 'center', justifyContent: 'center', padding: 12 },
  bigNumText: { color: '#1F2933', fontSize: 28, fontWeight: '700' },
  donutBody: { minHeight: 240, alignItems: 'center', justifyContent: 'center', padding: 18, gap: 16 },
  donutRing: {
    width: 150,
    height: 150,
    borderRadius: 75,
    borderWidth: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  donutTotal: { color: '#1F2933', fontSize: 20, fontWeight: '700' },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendText: { color: GloColors.textSecondary, fontSize: 12 },
  legendEmpty: { color: GloColors.textMuted, fontSize: 12 },
  assignedList: { padding: 8, gap: 2, minHeight: 120 },
  assignedItem: { paddingHorizontal: 10, paddingVertical: 8, color: '#2B343B', fontSize: 13 },
  assignedItemZebra: { backgroundColor: '#F5F7FA' },
  assignedEmpty: { color: GloColors.textMuted, fontSize: 12.5, padding: 12, textAlign: 'center' },
  totalFooter: {
    textAlign: 'right',
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: GloColors.textSecondary,
    fontSize: 12,
    borderTopWidth: 1,
    borderTopColor: '#EEF2F6',
  },
  totalNum: { color: '#1F2933', fontSize: 20, fontWeight: '700' },

  /* ── Agent Notes ── */
  notesWrap: { gap: 14 },
  noteComposerCard: {
    borderWidth: 1,
    borderColor: '#DCE3EA',
    borderRadius: 8,
    padding: 14,
    backgroundColor: '#F9FBFD',
    gap: 10,
  },
  noteComposerTitle: { color: GloColors.blueDark, fontSize: 14, fontWeight: '700' },
  noteInput: {
    minHeight: 74,
    borderWidth: 1,
    borderColor: '#CFD8E2',
    borderRadius: 6,
    padding: 10,
    backgroundColor: '#FFFFFF',
    color: GloColors.text,
    fontSize: 13.5,
    textAlignVertical: 'top',
  },
  noteControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  visRow: { flexDirection: 'row', gap: 6 },
  visChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: GloColors.border,
    backgroundColor: '#FFFFFF',
  },
  visChipActive: { borderColor: GloColors.blue, backgroundColor: GloColors.blueSoft },
  visText: { color: GloColors.textSecondary, fontSize: 12, fontWeight: '500' },
  visTextActive: { color: GloColors.blueDark, fontWeight: '600' },
  saveNoteBtn: {
    backgroundColor: GloColors.blue,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 16,
  },
  saveNoteBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '600' },
  noteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F5',
  },
  noteMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  noteAuthor: { color: GloColors.text, fontSize: 13, fontWeight: '700' },
  noteBadge: {
    backgroundColor: GloColors.blueSoft,
    color: GloColors.blueDark,
    fontSize: 10.5,
    fontWeight: '600',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  noteBadgePersonal: { backgroundColor: '#FEF3C7', color: '#92400E' },
  noteTime: { color: GloColors.textSecondary, fontSize: 11 },
  noteBody: { color: '#2B343B', fontSize: 13.5, lineHeight: 19 },
  deleteNoteBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
  },
  deleteNoteText: { color: '#B42318', fontSize: 11.5, fontWeight: '600' },
});
