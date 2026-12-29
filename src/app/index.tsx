import { useEffect, useMemo, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  Vibration,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { GloIcon } from '@/components/glocom-icons';
import { GloColors } from '@/constants/theme';
import { useOnlineAgents } from '@/hooks/use-online-agents';
import { useQueues } from '@/hooks/use-queues';
import {
  apiRequest,
  type AgentShiftEntry,
  type AnalyticsReport,
  type CallLogEntry,
  type ConversationSummary,
  type QueueStrategy,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useChatNotifications } from '@/lib/chat-notifications';
import { connectVoice } from '@/lib/voice';
import type { AudioRouteType, VoiceAudioDevice, VoiceSession, VoiceStatus } from '@/lib/voice.types';

const digits = [
  ['1', ''], ['2', 'ABC'], ['3', 'DEF'],
  ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'],
  ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'],
  ['*', ''], ['0', '+'], ['#', ''],
];

const QUEUE_STRATEGIES: QueueStrategy[] = ['Ring All', 'Round Robin', 'Least Recent', 'Callback'];

type WorkspaceTab = 'CRM' | 'Queues' | 'Agents';
type PhonePaneTab = 'Calls' | 'Phone';

type PhoneCall = {
  id: string;
  destination: string;
  demo: boolean;
  demoRings?: number;
  logId?: string;
  startedAt?: number;
  status: VoiceStatus;
  muted: boolean;
  mutedBeforeHold: boolean;
  held: boolean;
  route: AudioRouteType;
  audioDevices: VoiceAudioDevice[];
  session: VoiceSession | null;
};

const dtmfFrequencies: Record<string, [number, number]> = {
  '1': [697, 1209], '2': [697, 1336], '3': [697, 1477],
  '4': [770, 1209], '5': [770, 1336], '6': [770, 1477],
  '7': [852, 1209], '8': [852, 1336], '9': [852, 1477],
  '*': [941, 1209], '0': [941, 1336], '#': [941, 1477],
};

let dialToneContext: AudioContext | null = null;

function playDialTone(digit: string) {
  const frequencies = dtmfFrequencies[digit];
  if (!frequencies) return;
  if (Platform.OS !== 'web') {
    Vibration.vibrate(12);
    return;
  }

  const webAudio = globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext };
  const AudioContextConstructor = webAudio.AudioContext ?? webAudio.webkitAudioContext;
  if (!AudioContextConstructor) return;
  dialToneContext ??= new AudioContextConstructor();
  const context = dialToneContext;
  void context.resume();

  const now = context.currentTime;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.07, now + 0.008);
  gain.gain.setValueAtTime(0.07, now + 0.09);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
  gain.connect(context.destination);

  for (const frequency of frequencies) {
    const oscillator = context.createOscillator();
    oscillator.frequency.value = frequency;
    oscillator.connect(gain);
    oscillator.start(now);
    oscillator.stop(now + 0.14);
  }
}

function playDemoRingback() {
  if (Platform.OS !== 'web') {
    Vibration.vibrate(350);
    return;
  }
  const webAudio = globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext };
  const AudioContextConstructor = webAudio.AudioContext ?? webAudio.webkitAudioContext;
  if (!AudioContextConstructor) return;
  dialToneContext ??= new AudioContextConstructor();
  const context = dialToneContext;
  void context.resume();

  const now = context.currentTime;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.055, now + 0.015);
  gain.gain.setValueAtTime(0.055, now + 0.28);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
  gain.connect(context.destination);
  for (const frequency of [440, 480]) {
    const oscillator = context.createOscillator();
    oscillator.frequency.value = frequency;
    oscillator.connect(gain);
    oscillator.start(now);
    oscillator.stop(now + 0.36);
  }
}

export default function HomeScreen() {
  const { user, token } = useAuth();
  const { agents, loading: agentsLoading } = useOnlineAgents();
  const {
    queues,
    loading: queuesLoading,
    error: queuesError,
    createQueue,
    toggleQueue: toggleQueueApi,
    removeQueue,
  } = useQueues();
  const { setSelectedConversationId, refreshConversations } = useChatNotifications();
  const params = useLocalSearchParams<{ tab?: string; dial?: string }>();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const desktop = width >= 900;

  const [number, setNumber] = useState('');
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('Agents');
  const [phoneTab, setPhoneTab] = useState<PhonePaneTab>('Calls');
  const [tableSearch, setTableSearch] = useState('');
  const [agentSortAsc, setAgentSortAsc] = useState(true);
  const [queueMenuOpen, setQueueMenuOpen] = useState(false);
  const [newQueueName, setNewQueueName] = useState('');
  const [newQueueStrategy, setNewQueueStrategy] = useState<QueueStrategy>('Ring All');
  const [addingQueue, setAddingQueue] = useState(false);
  const [queueActionError, setQueueActionError] = useState('');

  const [calls, setCalls] = useState<PhoneCall[]>([]);
  const [callHistory, setCallHistory] = useState<CallLogEntry[]>([]);
  const [callHistoryLoading, setCallHistoryLoading] = useState(false);
  const [callHistoryError, setCallHistoryError] = useState('');
  const [shifts, setShifts] = useState<AgentShiftEntry[]>([]);
  const [shiftsLoading, setShiftsLoading] = useState(false);

  const [activeCallId, setActiveCallId] = useState<string | null>(null);
  const [addingCall, setAddingCall] = useState(false);
  const [dialing, setDialing] = useState(false);
  const [callError, setCallError] = useState('');
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferNumber, setTransferNumber] = useState('');
  const [transferring, setTransferring] = useState(false);
  const [doNotDisturb, setDoNotDisturb] = useState(false);
  const [demoMode, setDemoMode] = useState(true);

  const [analytics, setAnalytics] = useState<AnalyticsReport | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');

  const demoRingTimers = useRef(new Map<string, ReturnType<typeof setInterval>>());
  const pulseAnim = useRef(new Animated.Value(1)).current;

  const activeCall = calls.find((call) => call.id === activeCallId && call.status !== 'ended') ?? null;
  const liveCalls = calls.filter((call) => call.status !== 'ended');
  const callControlsReady = Boolean(activeCall?.demo || (activeCall?.session && activeCall.status === 'connected'));

  // Sync URL query params from sidebar / contacts toolbar
  useEffect(() => {
    if (params.tab === 'CRM' || params.tab === 'Queues' || params.tab === 'Agents') {
      setWorkspaceTab(params.tab);
    } else if (params.tab === 'Phone') {
      setPhoneTab('Phone');
    }
    if (typeof params.dial === 'string' && params.dial.trim()) {
      setNumber(params.dial.trim());
      setPhoneTab('Phone');
    }
  }, [params.tab, params.dial]);

  useEffect(() => {
    if (activeCall && (activeCall.status === 'ringing' || activeCall.status === 'connected')) {
      const pulse = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.25, duration: 600, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
        ])
      );
      pulse.start();
      return () => pulse.stop();
    }
    pulseAnim.setValue(1);
  }, [activeCall?.status, pulseAnim]);

  useEffect(() => () => {
    for (const timer of demoRingTimers.current.values()) clearInterval(timer);
    demoRingTimers.current.clear();
    if (Platform.OS !== 'web') Vibration.cancel();
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;
    const refresh = async () => {
      try {
        const result = await apiRequest<CallLogEntry[]>('/api/calls', {}, token);
        if (active) {
          setCallHistory(result);
          setCallHistoryError('');
        }
      } catch (error) {
        if (active) setCallHistoryError(error instanceof Error ? error.message : 'Unable to load call history.');
      } finally {
        if (active) setCallHistoryLoading(false);
      }
    };
    setCallHistoryLoading(true);
    void refresh();
    const interval = setInterval(refresh, 15_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [token]);

  useEffect(() => {
    if (workspaceTab !== 'Agents' || !token || !user || !['agent', 'supervisor'].includes(user.role)) return;
    let active = true;
    setShiftsLoading(true);
    const fetchShifts = () => {
      apiRequest<AgentShiftEntry[]>('/api/agent-shifts', {}, token)
        .then((data) => { if (active) setShifts(data); })
        .catch(() => {})
        .finally(() => { if (active) setShiftsLoading(false); });
    };
    fetchShifts();
    const interval = setInterval(fetchShifts, 20_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [workspaceTab, token, user?.role]);

  useEffect(() => {
    if (workspaceTab !== 'CRM' || !token) return;
    let active = true;
    const fetchAnalytics = () => {
      setAnalyticsLoading(true);
      apiRequest<AnalyticsReport>('/api/analytics', {}, token)
        .then((data) => { if (active) { setAnalytics(data); setAnalyticsError(''); } })
        .catch((err) => { if (active) setAnalyticsError(err instanceof Error ? err.message : 'Failed to load analytics.'); })
        .finally(() => { if (active) setAnalyticsLoading(false); });
    };
    fetchAnalytics();
    const interval = setInterval(fetchAnalytics, 60_000);
    return () => { active = false; clearInterval(interval); };
  }, [workspaceTab, token]);

  const onlineAgentsCount = useMemo(() => agents.filter((a) => a.online).length, [agents]);

  const filteredAgents = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    const rows = agents.map((agent) => ({
      ...agent,
      agentCode: agent.agentId || '—',
      statusText: agent.online ? 'Logged In (Idle)' : 'Offline',
      agentType: agent.role === 'supervisor' ? 'Supervisor' : 'Callback',
    }));
    const filtered = !q
      ? rows
      : rows.filter(
          (r) =>
            r.displayName.toLowerCase().includes(q) ||
            r.agentCode.includes(q) ||
            r.statusText.toLowerCase().includes(q)
        );
    return filtered.sort((a, b) => {
      if (a.online !== b.online) return Number(b.online) - Number(a.online);
      return agentSortAsc
        ? a.displayName.localeCompare(b.displayName)
        : b.displayName.localeCompare(a.displayName);
    });
  }, [agents, tableSearch, agentSortAsc]);

  const filteredQueues = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return queues.filter(
      (queue) => !q || queue.name.toLowerCase().includes(q) || queue.strategy.toLowerCase().includes(q)
    );
  }, [queues, tableSearch]);

  const joinedQueues = useMemo(() => queues.filter((q) => q.joined), [queues]);
  const activeQueueNames = joinedQueues.map((q) => q.name).join(', ');

  async function toggleQueue(queueId: string) {
    setQueueActionError('');
    try {
      await toggleQueueApi(queueId);
    } catch (err) {
      setQueueActionError(err instanceof Error ? err.message : 'Unable to update queue status.');
    }
  }

  async function handleCreateQueue() {
    const name = newQueueName.trim();
    if (!name || addingQueue) return;
    setAddingQueue(true);
    setQueueActionError('');
    try {
      await createQueue({ name, strategy: newQueueStrategy });
      setNewQueueName('');
    } catch (err) {
      setQueueActionError(err instanceof Error ? err.message : 'Unable to create queue.');
    } finally {
      setAddingQueue(false);
    }
  }

  async function handleDeleteQueue(queueId: string, queueName: string) {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (!window.confirm(`Delete queue "${queueName}"?`)) return;
    }
    setQueueActionError('');
    try {
      await removeQueue(queueId);
    } catch (err) {
      setQueueActionError(err instanceof Error ? err.message : 'Unable to delete queue.');
    }
  }

  async function chatWithAgent(agentId: string) {
    if (!token) return;
    try {
      const conversation = await apiRequest<ConversationSummary>(
        '/api/conversations',
        { method: 'POST', body: JSON.stringify({ userId: agentId }) },
        token
      );
      setSelectedConversationId(conversation.id);
      void refreshConversations();
      router.push('/chats');
    } catch {
      router.push('/chats');
    }
  }

  function updateCall(callId: string, patch: Partial<PhoneCall>) {
    setCalls((current) => current.map((call) => (call.id === callId ? { ...call, ...patch } : call)));
  }

  async function updateDemoCallLog(
    logId: string,
    status: 'in-progress' | 'completed' | 'canceled',
    durationSeconds?: number
  ) {
    if (!token) return;
    try {
      await apiRequest(
        `/api/calls/demo/${logId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status, ...(durationSeconds === undefined ? {} : { durationSeconds }) }),
        },
        token
      );
      const timestamp = new Date().toISOString();
      setCallHistory((current) =>
        current.map((entry) =>
          entry.id === logId
            ? {
                ...entry,
                status,
                answeredAt: status === 'in-progress' ? timestamp : entry.answeredAt,
                endedAt: status === 'completed' || status === 'canceled' ? timestamp : entry.endedAt,
                durationSeconds: durationSeconds ?? entry.durationSeconds,
              }
            : entry
        )
      );
    } catch (error) {
      setCallHistoryError(error instanceof Error ? error.message : 'Unable to update demo call history.');
    }
  }

  async function startCall() {
    const destination = number.trim();
    if (!token || !destination || dialing) return;
    const previousCall = activeCall;
    setDialing(true);
    setCallError('');
    try {
      if (previousCall && !previousCall.held) {
        await setCallHeld(previousCall, true);
      }

      const callId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      if (demoMode) {
        const demoLog = await apiRequest<CallLogEntry>(
          '/api/calls/demo',
          { method: 'POST', body: JSON.stringify({ to: destination }) },
          token
        );
        setCallHistory((current) => [demoLog, ...current]);
        setCalls((current) => [
          ...current,
          {
            id: callId,
            destination,
            demo: true,
            demoRings: 1,
            logId: demoLog.id,
            startedAt: Date.now(),
            status: 'ringing',
            muted: false,
            mutedBeforeHold: false,
            held: false,
            route: 'speaker',
            audioDevices: [],
            session: null,
          },
        ]);
        setActiveCallId(callId);
        setNumber('');
        setAddingCall(false);
        playDemoRingback();
        let ringCount = 1;
        const ringTimer = setInterval(() => {
          ringCount += 1;
          playDemoRingback();
          if (ringCount >= 10) {
            clearInterval(ringTimer);
            demoRingTimers.current.delete(callId);
            updateCall(callId, { status: 'connected', demoRings: ringCount });
            void updateDemoCallLog(demoLog.id, 'in-progress');
          } else {
            updateCall(callId, { demoRings: ringCount });
          }
        }, 1200);
        demoRingTimers.current.set(callId, ringTimer);
        return;
      }

      setCalls((current) => [
        ...current,
        {
          id: callId,
          destination,
          demo: false,
          status: 'connecting',
          muted: false,
          mutedBeforeHold: false,
          held: false,
          route: Platform.OS === 'web' ? 'speaker' : 'earpiece',
          audioDevices: [],
          session: null,
        },
      ]);
      setActiveCallId(callId);

      const result = await apiRequest<{ token: string }>(
        '/api/calls/token',
        { method: 'POST', body: JSON.stringify({}) },
        token
      );
      const session = await connectVoice(
        result.token,
        destination,
        callId,
        (status) => {
          updateCall(callId, { status });
          if (status === 'ended') setActiveCallId((current) => (current === callId ? null : current));
        },
        setCallError
      );
      const audioDevices = await session.getAudioDevices().catch(() => []);
      updateCall(callId, { session, audioDevices });
      setNumber('');
      setAddingCall(false);
    } catch (requestError) {
      setCalls((current) => current.filter((call) => call.status !== 'connecting'));
      setActiveCallId(previousCall?.id ?? null);
      if (previousCall?.demo && !previousCall.held) {
        updateCall(previousCall.id, { held: false, mutedBeforeHold: false });
      } else if (previousCall?.session && previousCall.held === false) {
        await previousCall.session.setHeld(false).catch(() => undefined);
        if (previousCall.session.holdMode === 'mute') {
          await previousCall.session.setMuted(previousCall.muted).catch(() => undefined);
        }
        updateCall(previousCall.id, { held: false, muted: previousCall.muted, mutedBeforeHold: false });
      }
      setCallError(requestError instanceof Error ? requestError.message : 'Call could not be started.');
    } finally {
      setDialing(false);
    }
  }

  async function toggleMute(call: PhoneCall) {
    if (call.demo) {
      updateCall(call.id, { muted: !call.muted });
      return;
    }
    if (!call.session) return;
    const muted = !call.muted;
    try {
      await call.session.setMuted(muted);
      updateCall(call.id, { muted });
    } catch (error) {
      setCallError(error instanceof Error ? error.message : 'Could not change mute state.');
    }
  }

  async function setCallHeld(call: PhoneCall, held: boolean) {
    if (call.held === held) return;
    if (call.demo) {
      updateCall(call.id, { held, mutedBeforeHold: held ? call.muted : false });
      return;
    }
    if (!call.session) return;
    try {
      if (held) {
        await call.session.setHeld(true);
        updateCall(call.id, {
          held: true,
          mutedBeforeHold: call.muted,
          muted: call.session.holdMode === 'mute' ? true : call.muted,
        });
      } else {
        await call.session.setHeld(false);
        if (call.session.holdMode === 'mute') await call.session.setMuted(call.mutedBeforeHold);
        updateCall(call.id, {
          held: false,
          muted: call.session.holdMode === 'mute' ? call.mutedBeforeHold : call.muted,
          mutedBeforeHold: false,
        });
      }
    } catch (error) {
      setCallError(error instanceof Error ? error.message : 'Could not change hold state.');
      throw error;
    }
  }

  async function toggleHold(call: PhoneCall) {
    try {
      await setCallHeld(call, !call.held);
    } catch (error) {
      setCallError(error instanceof Error ? error.message : 'Could not change hold state.');
    }
  }

  async function selectAudioRoute(call: PhoneCall, route: AudioRouteType) {
    if (call.demo) {
      updateCall(call.id, { route });
      return;
    }
    if (!call.session) return;
    try {
      await call.session.setAudioRoute(route);
      updateCall(call.id, { route });
      setCallError('');
    } catch (error) {
      setCallError(error instanceof Error ? error.message : `Could not switch to ${route}.`);
    }
  }

  async function executeTransfer(call: PhoneCall, destination: string) {
    if (!destination.trim()) return;
    setTransferring(true);
    try {
      if (call.demo) {
        if (call.logId) {
          await updateDemoCallLog(
            call.logId,
            'completed',
            call.startedAt ? Math.round((Date.now() - call.startedAt) / 1000) : 0
          );
        }
        updateCall(call.id, { status: 'ended' });
        setShowTransferModal(false);
        setTransferNumber('');
        setCallError(`Demo: Call transferred to ${destination}`);
      } else if (call.session && token) {
        await apiRequest(
          '/api/calls/transfer',
          {
            method: 'POST',
            body: JSON.stringify({
              callSid: (call.session as unknown as { parameters?: { CallSid?: string } }).parameters?.CallSid,
              destination,
            }),
          },
          token
        );
        await endCall(call);
        setShowTransferModal(false);
        setTransferNumber('');
      } else {
        setCallError('Cannot transfer: call not ready.');
      }
    } catch (error) {
      setCallError(error instanceof Error ? error.message : 'Transfer failed.');
    } finally {
      setTransferring(false);
    }
  }

  async function switchCall(nextCall: PhoneCall) {
    if (activeCall && activeCall.id !== nextCall.id && !activeCall.held) {
      await setCallHeld(activeCall, true);
    }
    if (nextCall.held) {
      await setCallHeld(nextCall, false);
    }
    setActiveCallId(nextCall.id);
    setAddingCall(false);
  }

  async function endCall(call: PhoneCall) {
    const ringTimer = demoRingTimers.current.get(call.id);
    if (ringTimer) {
      clearInterval(ringTimer);
      demoRingTimers.current.delete(call.id);
      if (Platform.OS !== 'web') Vibration.cancel();
    }
    if (call.demo && call.logId) {
      const completed = call.status === 'connected';
      const durationSeconds =
        completed && call.startedAt ? Math.max(0, Math.floor((Date.now() - call.startedAt) / 1000)) : 0;
      await updateDemoCallLog(call.logId, completed ? 'completed' : 'canceled', durationSeconds);
    }
    await call.session?.disconnect().catch((error) => {
      setCallError(error instanceof Error ? error.message : 'Could not end the call.');
    });
    updateCall(call.id, { status: 'ended' });
    const nextCall = calls.find((candidate) => candidate.id !== call.id && candidate.status !== 'ended');
    if (nextCall) {
      if (nextCall.session && nextCall.held) await setCallHeld(nextCall, false);
      setActiveCallId(nextCall.id);
    } else {
      setActiveCallId(null);
    }
  }

  function pressDigit(digit: string) {
    if (activeCall && !addingCall && activeCall.session) {
      void activeCall.session
        .sendDigits(digit)
        .catch((error) => setCallError(error instanceof Error ? error.message : 'Could not send keypad tone.'));
      return;
    }
    setNumber((value) => value + digit);
    playDialTone(digit);
  }

  function renderRightContent() {
    if (workspaceTab === 'Agents') {
      return (
        <View style={styles.tableCard}>
          {/* Search Input Row */}
          <View style={styles.tableSearchRow}>
            <GloIcon name="search" size={16} color="#9BA5AE" />
            <TextInput
              accessibilityLabel="Search agents"
              value={tableSearch}
              onChangeText={setTableSearch}
              placeholder="Search"
              placeholderTextColor="#B0B8C0"
              style={[styles.tableSearchInput, Platform.OS === 'web' && ({ outlineStyle: 'none' } as never)]}
            />
          </View>

          {/* Table Header */}
          <View style={styles.tableHeaderRow}>
            <Pressable
              onPress={() => setAgentSortAsc((v) => !v)}
              style={[styles.tableHeaderCell, { flex: 1.4, flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
              <Text style={styles.tableHeaderText}>Name</Text>
              <Text style={styles.sortArrow}>{agentSortAsc ? '⌃' : '⌄'}</Text>
            </Pressable>
            <View style={[styles.tableHeaderCell, { flex: 0.8 }]}>
              <Text style={styles.tableHeaderText}>Agent ID</Text>
            </View>
            <View style={[styles.tableHeaderCell, { flex: 1.2 }]}>
              <Text style={styles.tableHeaderText}>Status</Text>
            </View>
            <View style={[styles.tableHeaderCell, { flex: 0.9, borderRightWidth: 0 }]}>
              <Text style={styles.tableHeaderText}>Agent Type</Text>
            </View>
          </View>

          {/* Zebra-striped Rows */}
          <ScrollView style={styles.tableScroll} contentContainerStyle={styles.tableScrollContent}>
            {agentsLoading && filteredAgents.length === 0 ? (
              <Text style={styles.tableEmptyText}>Checking agent availability…</Text>
            ) : null}
            {!agentsLoading && filteredAgents.length === 0 ? (
              <Text style={styles.tableEmptyText}>No agents found.</Text>
            ) : null}

            {filteredAgents.map((agent, idx) => (
              <Pressable
                key={agent.id}
                onPress={() => {
                  void chatWithAgent(agent.id);
                }}
                style={({ hovered }: { hovered?: boolean }) => [
                  styles.tableRow,
                  idx % 2 === 1 && styles.tableRowZebra,
                  hovered && styles.tableRowHover,
                ]}>
                <View style={[styles.tableCell, { flex: 1.4, flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
                  <View
                    style={[
                      styles.statusDot,
                      { backgroundColor: agent.online ? GloColors.online : GloColors.offline },
                    ]}
                  />
                  <Text numberOfLines={1} style={styles.tableCellText}>
                    {agent.displayName}
                  </Text>
                </View>
                <View style={[styles.tableCell, { flex: 0.8 }]}>
                  <Text style={styles.tableCellText}>{agent.agentCode}</Text>
                </View>
                <View style={[styles.tableCell, { flex: 1.2 }]}>
                  <Text
                    style={[
                      styles.tableCellText,
                      !agent.online && { color: GloColors.textSecondary },
                    ]}>
                    {agent.statusText}
                  </Text>
                </View>
                <View style={[styles.tableCell, { flex: 0.9 }]}>
                  <Text style={styles.tableCellText}>{agent.agentType}</Text>
                </View>
              </Pressable>
            ))}

            {/* Blank filler zebra rows for authentic desktop table look */}
            {desktop &&
              Array.from({ length: Math.max(0, 12 - filteredAgents.length) }).map((_, i) => (
                <View
                  key={`filler-${i}`}
                  style={[
                    styles.tableFillerRow,
                    (filteredAgents.length + i) % 2 === 1 && styles.tableRowZebra,
                  ]}
                />
              ))}

            {/* Agent Shifts Section */}
            {(user?.role === 'agent' || user?.role === 'supervisor') && (shifts.length > 0 || shiftsLoading) && (
              <View style={styles.shiftsSection}>
                <Text style={styles.shiftsTitle}>Attendance & Shift Logs</Text>
                {shiftsLoading && shifts.length === 0 ? (
                  <Text style={styles.tableEmptyText}>Loading shift logs…</Text>
                ) : null}
                {shifts.slice(0, 10).map((shift) => (
                  <View key={shift.id} style={styles.shiftRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.shiftName}>{shift.agentName}</Text>
                      <Text style={styles.shiftMeta}>
                        Login:{' '}
                        {new Date(shift.loginAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.shiftStatus,
                        { color: shift.status === 'active' ? GloColors.success : GloColors.textSecondary },
                      ]}>
                      {shift.status === 'active'
                        ? '● Active now'
                        : `${shift.durationMinutes} min`}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
        </View>
      );
    }

    if (workspaceTab === 'Queues') {
      return (
        <View style={styles.tableCard}>
          <View style={styles.tableSearchRow}>
            <GloIcon name="search" size={16} color="#9BA5AE" />
            <TextInput
              accessibilityLabel="Search queues"
              value={tableSearch}
              onChangeText={setTableSearch}
              placeholder="Search queues"
              placeholderTextColor="#B0B8C0"
              style={[styles.tableSearchInput, Platform.OS === 'web' && ({ outlineStyle: 'none' } as never)]}
            />
          </View>

          {/* Add Queue Form */}
          <View style={styles.addQueueBar}>
            <TextInput
              accessibilityLabel="New queue name"
              value={newQueueName}
              onChangeText={setNewQueueName}
              onSubmitEditing={() => {
                void handleCreateQueue();
              }}
              placeholder="Add call center queue (e.g. Support, Sales, Billing)"
              placeholderTextColor="#9BA5AE"
              style={[styles.addQueueInput, Platform.OS === 'web' && ({ outlineStyle: 'none' } as never)]}
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strategyRow}>
              {QUEUE_STRATEGIES.map((strategy) => (
                <Pressable
                  key={strategy}
                  onPress={() => setNewQueueStrategy(strategy)}
                  style={[
                    styles.strategyChip,
                    newQueueStrategy === strategy && styles.strategyChipActive,
                  ]}>
                  <Text
                    style={[
                      styles.strategyChipText,
                      newQueueStrategy === strategy && styles.strategyChipTextActive,
                    ]}>
                    {strategy}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add queue"
              disabled={!newQueueName.trim() || addingQueue}
              onPress={() => {
                void handleCreateQueue();
              }}
              style={[
                styles.addQueueBtn,
                (!newQueueName.trim() || addingQueue) && styles.disabledBtn,
              ]}>
              <Text style={styles.addQueueBtnText}>{addingQueue ? 'Adding…' : '+ Add'}</Text>
            </Pressable>
          </View>

          {!!(queueActionError || queuesError) && (
            <Text style={styles.queueErrorText}>{queueActionError || queuesError}</Text>
          )}

          <View style={styles.tableHeaderRow}>
            <View style={[styles.tableHeaderCell, { flex: 1.5 }]}>
              <Text style={styles.tableHeaderText}>Queue Name</Text>
            </View>
            <View style={[styles.tableHeaderCell, { flex: 0.7 }]}>
              <Text style={styles.tableHeaderText}>Logged In</Text>
            </View>
            <View style={[styles.tableHeaderCell, { flex: 0.7 }]}>
              <Text style={styles.tableHeaderText}>Waiting</Text>
            </View>
            <View style={[styles.tableHeaderCell, { flex: 1, borderRightWidth: 0 }]}>
              <Text style={styles.tableHeaderText}>Status</Text>
            </View>
          </View>

          <ScrollView style={styles.tableScroll}>
            {queuesLoading && queues.length === 0 ? (
              <Text style={styles.tableEmptyText}>Loading queues…</Text>
            ) : null}
            {!queuesLoading && filteredQueues.length === 0 ? (
              <Text style={styles.tableEmptyText}>
                {queues.length === 0
                  ? 'No call center queues created yet. Use the bar above to add one.'
                  : 'No queues match your search.'}
              </Text>
            ) : null}
            {filteredQueues.map((queue, idx) => (
              <Pressable
                key={queue.id}
                onPress={() => {
                  void toggleQueue(queue.id);
                }}
                style={({ hovered }: { hovered?: boolean }) => [
                  styles.tableRow,
                  idx % 2 === 1 && styles.tableRowZebra,
                  hovered && styles.tableRowHover,
                ]}>
                <View style={[styles.tableCell, { flex: 1.5, flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
                  <View
                    style={[
                      styles.statusDot,
                      { backgroundColor: queue.joined ? GloColors.online : GloColors.offline },
                    ]}
                  />
                  <Text numberOfLines={1} style={styles.tableCellText}>
                    {queue.name}
                  </Text>
                </View>
                <View style={[styles.tableCell, { flex: 0.7 }]}>
                  <Text style={styles.tableCellText}>{queue.loggedInCount}</Text>
                </View>
                <View style={[styles.tableCell, { flex: 0.7 }]}>
                  <Text style={styles.tableCellText}>{queue.waitingCount}</Text>
                </View>
                <View
                  style={[
                    styles.tableCell,
                    { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
                  ]}>
                  <Text
                    style={[
                      styles.tableCellText,
                      { color: queue.joined ? GloColors.success : GloColors.textSecondary, fontWeight: '600' },
                    ]}>
                    {queue.joined ? 'Logged In' : 'Logged Out'}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${queue.name}`}
                    onPress={(e) => {
                      e.stopPropagation?.();
                      void handleDeleteQueue(queue.id, queue.name);
                    }}
                    style={styles.deleteQueueBtn}>
                    <Text style={styles.deleteQueueBtnText}>×</Text>
                  </Pressable>
                </View>
              </Pressable>
            ))}
            {desktop &&
              Array.from({ length: Math.max(0, 11 - filteredQueues.length) }).map((_, i) => (
                <View
                  key={`qfill-${i}`}
                  style={[
                    styles.tableFillerRow,
                    (filteredQueues.length + i) % 2 === 1 && styles.tableRowZebra,
                  ]}
                />
              ))}
          </ScrollView>
        </View>
      );
    }

    // CRM Analytics Dashboard
    return (
      <View style={styles.tableCard}>
        <View style={styles.tableHeaderRow}>
          <View style={[styles.tableHeaderCell, { flex: 1, borderRightWidth: 0, flexDirection: 'row', justifyContent: 'space-between' }]}>
            <Text style={styles.tableHeaderText}>CRM Analytics Dashboard</Text>
            {analyticsLoading && <Text style={styles.crmRefreshing}>Refreshing…</Text>}
          </View>
        </View>
        <ScrollView style={styles.tableScroll} contentContainerStyle={styles.crmContent}>
          {!!analyticsError && <Text style={styles.crmError}>{analyticsError}</Text>}

          <Text style={styles.crmSectionLabel}>Calls Summary</Text>
          <View style={styles.crmStatRow}>
            <View style={styles.crmStatCard}>
              <Text style={styles.crmStatValue}>{analytics?.calls.today ?? '—'}</Text>
              <Text style={styles.crmStatLabel}>Today</Text>
            </View>
            <View style={styles.crmStatCard}>
              <Text style={styles.crmStatValue}>{analytics?.calls.thisWeek ?? '—'}</Text>
              <Text style={styles.crmStatLabel}>This Week</Text>
            </View>
            <View style={styles.crmStatCard}>
              <Text style={styles.crmStatValue}>{analytics?.calls.last30Days ?? '—'}</Text>
              <Text style={styles.crmStatLabel}>Last 30 Days</Text>
            </View>
            <View style={styles.crmStatCard}>
              <Text style={styles.crmStatValue}>
                {analytics
                  ? `${Math.floor(analytics.calls.avgDurationSeconds / 60)}m ${analytics.calls.avgDurationSeconds % 60}s`
                  : '—'}
              </Text>
              <Text style={styles.crmStatLabel}>Avg Duration</Text>
            </View>
            <View style={styles.crmStatCard}>
              <Text style={styles.crmStatValue}>{analytics?.calls.busiestHour ?? '—'}</Text>
              <Text style={styles.crmStatLabel}>Busiest Hour</Text>
            </View>
          </View>

          <Text style={styles.crmSectionLabel}>Calls — Last 7 Days</Text>
          <View style={styles.crmBarChart}>
            {(
              analytics?.calls.byDay ??
              ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label) => ({ label, count: 0 }))
            ).map((day) => {
              const maxCount = Math.max(...(analytics?.calls.byDay.map((d) => d.count) ?? [1]), 1);
              const pct = maxCount > 0 ? day.count / maxCount : 0;
              return (
                <View key={day.label} style={styles.crmBarCol}>
                  <Text style={styles.crmBarCount}>{day.count || ''}</Text>
                  <View style={styles.crmBarTrack}>
                    <View
                      style={[
                        styles.crmBarFill,
                        { height: `${Math.max(pct * 100, day.count > 0 ? 6 : 0)}%` as `${number}%` },
                      ]}
                    />
                  </View>
                  <Text style={styles.crmBarLabel}>{day.label}</Text>
                </View>
              );
            })}
          </View>

          <Text style={styles.crmSectionLabel}>WhatsApp & Internal Inquiries</Text>
          <View style={styles.crmStatRow}>
            <View style={styles.crmStatCard}>
              <Text style={[styles.crmStatValue, { color: GloColors.success }]}>
                {analytics?.inquiries.whatsappToday ?? '—'}
              </Text>
              <Text style={styles.crmStatLabel}>WhatsApp Today</Text>
            </View>
            <View style={styles.crmStatCard}>
              <Text style={[styles.crmStatValue, { color: GloColors.success }]}>
                {analytics?.inquiries.whatsappThisWeek ?? '—'}
              </Text>
              <Text style={styles.crmStatLabel}>This Week</Text>
            </View>
            <View style={styles.crmStatCard}>
              <Text style={[styles.crmStatValue, { color: GloColors.success }]}>
                {analytics?.inquiries.whatsappLast30 ?? '—'}
              </Text>
              <Text style={styles.crmStatLabel}>Last 30 Days</Text>
            </View>
            <View style={styles.crmStatCard}>
              <Text style={[styles.crmStatValue, { color: GloColors.amber }]}>
                {analytics?.inquiries.openInquiries ?? '—'}
              </Text>
              <Text style={styles.crmStatLabel}>Open Inquiries</Text>
            </View>
            <View style={styles.crmStatCard}>
              <Text style={styles.crmStatValue}>
                {analytics?.inquiries.internalChatsLast30 ?? '—'}
              </Text>
              <Text style={styles.crmStatLabel}>Internal (30d)</Text>
            </View>
          </View>

          {(analytics?.calls.topNumbers.length ?? 0) > 0 && (
            <>
              <Text style={styles.crmSectionLabel}>Top Dialled Numbers</Text>
              <View style={styles.crmSubTable}>
                {analytics!.calls.topNumbers.map((entry, i) => (
                  <View
                    key={entry.number}
                    style={[styles.crmTopNumRow, i % 2 === 1 && styles.tableRowZebra]}>
                    <Text style={styles.crmTopNumRank}>#{i + 1}</Text>
                    <Text style={styles.crmTopNumVal}>{entry.number}</Text>
                    <View style={styles.crmTopNumBadge}>
                      <Text style={styles.crmTopNumBadgeText}>
                        {entry.count} call{entry.count !== 1 ? 's' : ''}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          )}

          <Text style={styles.crmFootnote}>
            Refreshes every 60 seconds · {user?.role === 'supervisor' ? 'Global call center metrics (Supervisor view)' : `Calls tracked for ${user?.displayName || 'your account'}`}
          </Text>
        </ScrollView>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={[
          styles.pageContainer,
          desktop && styles.pageContainerDesktop,
          !desktop && { paddingBottom: 76 + insets.bottom },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        {/* ══════════════ LEFT COLUMN: Queues + Calls/Phone ══════════════ */}
        <View style={[styles.leftCol, desktop && styles.leftColDesktop]}>
          {/* Voice Queues Header */}
          <View style={styles.queueBlock}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Text style={styles.queueLabel}>
                Voice Queues (Logged in: {joinedQueues.length})
              </Text>
              {user?.agentId ? (
                <Text style={styles.myAgentIdBadge}>Agent ID: {user.agentId}</Text>
              ) : null}
            </View>
            <View style={styles.queueRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Select voice queues"
                onPress={() => setQueueMenuOpen((o) => !o)}
                style={styles.queueChip}>
                <Text numberOfLines={1} style={styles.queueChipText}>
                  {activeQueueNames || (queues.length === 0 ? 'No queues configured' : 'Not logged into any queue')}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Manage queues"
                onPress={() => setQueueMenuOpen((o) => !o)}
                style={styles.hkButton}>
                <Text style={styles.hkButtonText}>HK</Text>
              </Pressable>
            </View>

            {queueMenuOpen && (
              <View style={styles.queueDropdown}>
                {queues.length === 0 ? (
                  <Pressable
                    onPress={() => {
                      setQueueMenuOpen(false);
                      setWorkspaceTab('Queues');
                    }}
                    style={styles.queueOption}>
                    <Text style={[styles.queueOptionName, { color: GloColors.blue }]}>
                      + Create your first queue
                    </Text>
                  </Pressable>
                ) : (
                  queues.map((queue) => (
                    <Pressable
                      key={queue.id}
                      onPress={() => {
                        void toggleQueue(queue.id);
                      }}
                      style={[styles.queueOption, queue.joined && styles.queueOptionActive]}>
                      <Text style={styles.queueOptionName}>{queue.name}</Text>
                      <Text style={styles.queueOptionCheck}>{queue.joined ? '✓' : ''}</Text>
                    </Pressable>
                  ))
                )}
              </View>
            )}
          </View>

          {/* Calls / Phone Split Card */}
          <View style={[styles.callsCard, desktop && styles.callsCardDesktop]}>
            {/* Split Tabs */}
            <View style={styles.phoneTabs}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setPhoneTab('Calls')}
                style={[styles.phoneTab, phoneTab === 'Calls' && styles.phoneTabActive]}>
                <Text style={[styles.phoneTabText, phoneTab === 'Calls' && styles.phoneTabTextActive]}>
                  Calls ({liveCalls.length})
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setPhoneTab('Phone')}
                style={[styles.phoneTab, phoneTab === 'Phone' && styles.phoneTabActive]}>
                <Text style={[styles.phoneTabText, phoneTab === 'Phone' && styles.phoneTabTextActive]}>
                  Phone
                </Text>
              </Pressable>
            </View>

            {phoneTab === 'Calls' ? (
              <View style={styles.callsPane}>
                {/* Name | Status pale-blue header matching Screenshot 2 */}
                <View style={styles.callsHeaderRow}>
                  <View style={[styles.callsHeaderCell, { flex: 1, borderRightWidth: 1, borderRightColor: '#C5DCF2' }]}>
                    <Text style={styles.tableHeaderText}>Name</Text>
                  </View>
                  <View style={[styles.callsHeaderCell, { flex: 1 }]}>
                    <Text style={styles.tableHeaderText}>Status</Text>
                  </View>
                </View>

                {/* Active Live/Demo Calls Area */}
                <View style={styles.activeCallsBox}>
                  {liveCalls.length === 0 ? (
                    <Text style={styles.emptySmallHint}> </Text>
                  ) : (
                    liveCalls.map((call) => (
                      <Pressable
                        key={call.id}
                        onPress={() => {
                          void switchCall(call);
                          setPhoneTab('Phone');
                        }}
                        style={[
                          styles.activeCallRow,
                          call.id === activeCallId && styles.activeCallRowSelected,
                        ]}>
                        <Text numberOfLines={1} style={styles.activeCallRowName}>
                          {call.destination}
                        </Text>
                        <Text style={styles.activeCallRowStatus}>
                          {call.held ? 'On hold' : call.status}
                        </Text>
                      </Pressable>
                    ))
                  )}
                </View>

                {/* Large soft gray "No active calls" / Recent Call History panel */}
                <View style={styles.callsLowerArea}>
                  {liveCalls.length === 0 && callHistory.length === 0 ? (
                    <View style={styles.noActiveCallsBox}>
                      <Text style={styles.noActiveCallsText}>
                        {callHistoryLoading ? 'Loading calls…' : 'No active calls'}
                      </Text>
                    </View>
                  ) : liveCalls.length === 0 ? (
                    <ScrollView style={styles.historyScroll} contentContainerStyle={styles.historyContent}>
                      <Text style={styles.historyCenterLabel}>No active calls</Text>
                      <View style={styles.historyDivider} />
                      <Text style={styles.historySectionTitle}>
                        Recent Calls ({callHistory.length})
                      </Text>
                      {callHistory.slice(0, 12).map((call) => {
                        const target = call.direction === 'outbound' ? call.to : call.from;
                        const status = call.status.replace('-', ' ');
                        const time = new Date(call.startedAt).toLocaleTimeString([], {
                          hour: 'numeric',
                          minute: '2-digit',
                        });
                        return (
                          <Pressable
                            key={call.id}
                            onPress={() => {
                              setNumber(target);
                              setPhoneTab('Phone');
                            }}
                            style={styles.historyRow}>
                            <View style={{ flex: 1 }}>
                              <Text numberOfLines={1} style={styles.historyNumber}>{target}</Text>
                              <Text style={styles.historyMeta}>
                                {call.direction === 'outbound' ? 'Outgoing' : 'Incoming'} · {status}
                                {call.mode === 'demo' ? ' · Demo' : ''}
                              </Text>
                            </View>
                            <View style={{ alignItems: 'flex-end' }}>
                              <Text style={styles.historyTime}>{time}</Text>
                              <Text style={styles.historyDuration}>
                                {call.durationSeconds
                                  ? `${Math.floor(call.durationSeconds / 60)}:${String(call.durationSeconds % 60).padStart(2, '0')}`
                                  : '—'}
                              </Text>
                            </View>
                          </Pressable>
                        );
                      })}
                      {!!callHistoryError && <Text style={styles.callError}>{callHistoryError}</Text>}
                    </ScrollView>
                  ) : (
                    <View style={styles.noActiveCallsBox}>
                      <Pressable
                        onPress={() => setPhoneTab('Phone')}
                        style={styles.openControlsBtn}>
                        <Text style={styles.openControlsBtnText}>Open Call Controls</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              </View>
            ) : (
              /* Phone Dialpad Pane */
              <View style={styles.dialpadPane}>
                <View style={styles.phoneStatusRow}>
                  <Animated.View
                    style={[
                      styles.statusDot,
                      {
                        backgroundColor: demoMode ? GloColors.online : GloColors.blue,
                        transform: [{ scale: activeCall ? pulseAnim : 1 }],
                      },
                    ]}
                  />
                  <Text style={styles.phoneStatusText}>
                    {activeCall
                      ? `${activeCall.demo ? 'DEMO · ' : ''}${activeCall.status.toUpperCase()}`
                      : demoMode
                      ? 'DEMO MODE'
                      : 'LIVE SOFTPHONE'}
                  </Text>
                  {activeCall && <Text style={styles.phoneStatusDest}>{activeCall.destination}</Text>}
                </View>

                {activeCall && !addingCall ? (
                  <View style={styles.activeCallControlsBox}>
                    <Text style={styles.activeCallBigStatus}>
                      {activeCall.held
                        ? 'On hold'
                        : activeCall.demo && activeCall.status === 'ringing'
                        ? `Ringing ${activeCall.demoRings ?? 1}/10`
                        : activeCall.status === 'connected'
                        ? activeCall.demo
                          ? 'Demo connected'
                          : 'Connected'
                        : activeCall.status === 'ended'
                        ? 'Call ended'
                        : 'Calling…'}
                    </Text>
                    <Text style={styles.activeCallBigNumber}>{activeCall.destination}</Text>
                    {activeCall.demo && (
                      <Text style={styles.demoHint}>DEMO SIMULATION · NO PHONE NETWORK</Text>
                    )}

                    {liveCalls.length > 1 && (
                      <View style={styles.callSwitcher}>
                        {liveCalls.map((call) => (
                          <Pressable
                            key={call.id}
                            onPress={() => {
                              void switchCall(call);
                            }}
                            style={[
                              styles.callChip,
                              call.id === activeCall.id && styles.callChipActive,
                            ]}>
                            <Text
                              style={[
                                styles.callChipText,
                                call.id === activeCall.id && styles.callChipTextActive,
                              ]}>
                              {call.held ? 'Held · ' : ''}
                              {call.destination}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    )}

                    <View style={styles.controlGrid}>
                      <Pressable
                        disabled={!callControlsReady}
                        onPress={() => {
                          void toggleMute(activeCall);
                        }}
                        style={[
                          styles.controlBtn,
                          activeCall.muted && styles.controlBtnActive,
                          !callControlsReady && styles.disabledBtn,
                        ]}>
                        <Text style={styles.controlGlyph}>{activeCall.muted ? '×' : '●'}</Text>
                        <Text style={styles.controlText}>{activeCall.muted ? 'Unmute' : 'Mute'}</Text>
                      </Pressable>
                      <Pressable
                        disabled={!callControlsReady}
                        onPress={() => {
                          void toggleHold(activeCall);
                        }}
                        style={[
                          styles.controlBtn,
                          activeCall.held && styles.controlBtnActive,
                          !callControlsReady && styles.disabledBtn,
                        ]}>
                        <Text style={styles.controlGlyph}>{activeCall.held ? '▶' : 'Ⅱ'}</Text>
                        <Text style={styles.controlText}>{activeCall.held ? 'Resume' : 'Hold'}</Text>
                      </Pressable>
                      <Pressable
                        disabled={!callControlsReady}
                        onPress={() => {
                          void selectAudioRoute(
                            activeCall,
                            activeCall.route === 'speaker' ? 'earpiece' : 'speaker'
                          );
                        }}
                        style={[
                          styles.controlBtn,
                          activeCall.route === 'speaker' && styles.controlBtnActive,
                          !callControlsReady && styles.disabledBtn,
                        ]}>
                        <Text style={styles.controlGlyph}>◖))</Text>
                        <Text style={styles.controlText}>Speaker</Text>
                      </Pressable>
                      <Pressable
                        disabled={!callControlsReady}
                        onPress={() => {
                          setTransferNumber('');
                          setShowTransferModal(true);
                          setCallError('');
                        }}
                        style={[
                          styles.controlBtn,
                          showTransferModal && styles.controlBtnActive,
                          !callControlsReady && styles.disabledBtn,
                        ]}>
                        <Text style={styles.controlGlyph}>⇄</Text>
                        <Text style={styles.controlText}>Transfer</Text>
                      </Pressable>
                      <Pressable
                        disabled={!callControlsReady}
                        onPress={() => {
                          setNumber('');
                          setAddingCall(true);
                          setCallError('');
                        }}
                        style={[styles.controlBtn, !callControlsReady && styles.disabledBtn]}>
                        <Text style={styles.controlGlyph}>＋</Text>
                        <Text style={styles.controlText}>Add call</Text>
                      </Pressable>
                      <Pressable
                        disabled={!activeCall.demo && !activeCall.session}
                        onPress={() => {
                          void endCall(activeCall);
                        }}
                        style={[
                          styles.controlBtn,
                          styles.endCallBtn,
                          !activeCall.demo && !activeCall.session && styles.disabledBtn,
                        ]}>
                        <Text style={[styles.controlGlyph, { color: '#FFFFFF' }]}>☎</Text>
                        <Text style={[styles.controlText, { color: '#FFFFFF' }]}>End</Text>
                      </Pressable>
                    </View>

                    {showTransferModal && (
                      <View style={styles.transferModal}>
                        <Text style={styles.transferTitle}>Transfer Call</Text>
                        <TextInput
                          value={transferNumber}
                          onChangeText={setTransferNumber}
                          placeholder="+27 or extension"
                          placeholderTextColor="#B0B8C0"
                          keyboardType="phone-pad"
                          style={styles.transferInput}
                          autoFocus
                        />
                        <View style={styles.transferActions}>
                          <Pressable
                            onPress={() => {
                              setShowTransferModal(false);
                              setTransferNumber('');
                            }}
                            style={styles.transferCancel}>
                            <Text style={styles.transferCancelText}>Cancel</Text>
                          </Pressable>
                          <Pressable
                            disabled={!transferNumber.trim() || transferring}
                            onPress={() => {
                              void executeTransfer(activeCall, transferNumber);
                            }}
                            style={[
                              styles.transferConfirm,
                              (!transferNumber.trim() || transferring) && styles.disabledBtn,
                            ]}>
                            <Text style={styles.transferConfirmText}>
                              {transferring ? 'Sending…' : 'Transfer'}
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    )}
                  </View>
                ) : (
                  <View style={styles.dialerBody}>
                    {addingCall && activeCall && (
                      <View style={styles.addCallBanner}>
                        <Text style={styles.addCallBannerText}>Current call will be held.</Text>
                        <Pressable
                          onPress={() => {
                            setAddingCall(false);
                            setNumber('');
                          }}>
                          <Text style={styles.cancelAddCall}>Cancel</Text>
                        </Pressable>
                      </View>
                    )}
                    <View style={styles.numberEntry}>
                      <TextInput
                        accessibilityLabel="Phone number"
                        value={number}
                        onChangeText={setNumber}
                        placeholder="Enter number to dial"
                        placeholderTextColor="#ADB6BE"
                        keyboardType="phone-pad"
                        style={[styles.numberInput, Platform.OS === 'web' && ({ outlineStyle: 'none' } as never)]}
                        textAlign="center"
                      />
                      {number.length > 0 && (
                        <Pressable onPress={() => setNumber((v) => v.slice(0, -1))}>
                          <Text style={styles.deleteGlyph}>⌫</Text>
                        </Pressable>
                      )}
                    </View>

                    <View style={styles.keypad}>
                      {digits.map(([digit, letters]) => (
                        <Pressable
                          key={digit}
                          accessibilityLabel={`Dial ${digit}`}
                          onPress={() => pressDigit(digit)}
                          style={({ pressed }) => [styles.digitKey, pressed && styles.digitKeyPressed]}>
                          <Text style={styles.digitText}>{digit}</Text>
                          {letters ? <Text style={styles.digitLetters}>{letters}</Text> : null}
                        </Pressable>
                      ))}
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      disabled={!number.trim() || dialing}
                      onPress={() => {
                        void startCall();
                      }}
                      style={[
                        styles.callButton,
                        (!number.trim() || dialing) && styles.disabledBtn,
                      ]}>
                      <GloIcon name="phoneHandset" size={24} color="#FFFFFF" filled />
                    </Pressable>
                  </View>
                )}

                {!!callError && <Text style={styles.callError}>{callError}</Text>}

                <View style={styles.phoneFooter}>
                  <Pressable onPress={() => setNumber('')} style={styles.footerBtn}>
                    <Text style={styles.footerText}>CLEAR</Text>
                  </Pressable>
                  <Pressable onPress={() => setDoNotDisturb((v) => !v)} style={styles.footerBtn}>
                    <Text style={[styles.footerText, doNotDisturb && styles.footerTextActive]}>
                      {doNotDisturb ? 'DND ON' : 'DND'}
                    </Text>
                  </Pressable>
                  <Pressable
                    disabled={liveCalls.length > 0}
                    onPress={() => setDemoMode((v) => !v)}
                    style={styles.footerBtn}>
                    <Text style={[styles.footerText, demoMode && styles.footerTextActive]}>
                      {demoMode ? 'DEMO MODE' : 'LIVE CALLS'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        </View>

        {/* ══════════════ RIGHT COLUMN: Pill Tabs + Table Card ══════════════ */}
        <View style={[styles.rightCol, desktop && styles.rightColDesktop]}>
          <View style={styles.pillTabs}>
            {(['CRM', 'Queues', 'Agents'] as WorkspaceTab[]).map((tab) => {
              const active = workspaceTab === tab;
              const label =
                tab === 'Queues'
                  ? `Queues (${queues.length})`
                  : tab === 'Agents'
                  ? `Agents (${onlineAgentsCount})`
                  : 'CRM';
              return (
                <Pressable
                  key={tab}
                  accessibilityRole="button"
                  onPress={() => {
                    setWorkspaceTab(tab);
                    setTableSearch('');
                  }}
                  style={[styles.pillTab, active && styles.pillTabActive]}>
                  <Text style={[styles.pillTabText, active && styles.pillTabTextActive]}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {renderRightContent()}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: GloColors.white,
  },
  pageContainer: {
    flexGrow: 1,
    padding: 14,
    gap: 16,
    backgroundColor: GloColors.white,
  },
  pageContainerDesktop: {
    flexDirection: 'row',
    alignItems: 'stretch',
    padding: 20,
    gap: 18,
    minHeight: '100%' as never,
  },

  /* ── Left Column ── */
  leftCol: {
    gap: 14,
  },
  leftColDesktop: {
    width: 380,
    flexShrink: 0,
  },
  queueBlock: {
    gap: 8,
    position: 'relative',
    zIndex: 25,
  },
  queueLabel: {
    color: GloColors.blue,
    fontSize: 13.5,
    fontWeight: '500',
  },
  myAgentIdBadge: {
    color: GloColors.blueDark,
    backgroundColor: GloColors.blueSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    fontSize: 11,
    fontWeight: '600',
  },
  queueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  queueChip: {
    flex: 1,
    minHeight: 40,
    backgroundColor: '#F3F4F6',
    borderRadius: 4,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  queueChipText: {
    color: '#2B343B',
    fontSize: 13,
  },
  hkButton: {
    width: 44,
    height: 40,
    borderRadius: 4,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hkButtonText: {
    color: '#2B343B',
    fontSize: 13,
    fontWeight: '500',
  },
  queueDropdown: {
    position: 'absolute',
    top: 72,
    left: 0,
    right: 0,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: GloColors.border,
    borderRadius: 6,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 6,
    zIndex: 40,
  },
  queueOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  queueOptionActive: {
    backgroundColor: GloColors.bluePale,
  },
  queueOptionName: {
    color: GloColors.text,
    fontSize: 13,
  },
  queueOptionCheck: {
    color: GloColors.blue,
    fontWeight: '700',
  },

  /* ── Calls / Phone Card ── */
  callsCard: {
    borderWidth: 1,
    borderColor: GloColors.border,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    minHeight: 420,
  },
  callsCardDesktop: {
    flex: 1,
    minHeight: 540,
  },
  phoneTabs: {
    height: 36,
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: GloColors.border,
  },
  phoneTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  phoneTabActive: {
    backgroundColor: GloColors.blue,
  },
  phoneTabText: {
    color: '#2B343B',
    fontSize: 13,
    fontWeight: '500',
  },
  phoneTabTextActive: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  callsPane: {
    flex: 1,
    flexDirection: 'column',
  },
  callsHeaderRow: {
    height: 34,
    flexDirection: 'row',
    backgroundColor: GloColors.blueSoft,
    borderBottomWidth: 1,
    borderBottomColor: '#C5DCF2',
  },
  callsHeaderCell: {
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  activeCallsBox: {
    minHeight: 118,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: GloColors.border,
  },
  emptySmallHint: {
    height: 20,
  },
  activeCallRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F5',
  },
  activeCallRowSelected: {
    backgroundColor: GloColors.bluePale,
  },
  activeCallRowName: {
    flex: 1,
    color: GloColors.text,
    fontSize: 13,
    fontWeight: '500',
  },
  activeCallRowStatus: {
    color: GloColors.blue,
    fontSize: 12,
    textTransform: 'capitalize',
  },
  callsLowerArea: {
    flex: 1,
    backgroundColor: '#F3F4F5',
  },
  noActiveCallsBox: {
    flex: 1,
    minHeight: 220,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  noActiveCallsText: {
    color: '#6E7780',
    fontSize: 15,
    fontWeight: '400',
  },
  openControlsBtn: {
    backgroundColor: GloColors.blue,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 6,
  },
  openControlsBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '600',
  },
  historyScroll: {
    flex: 1,
  },
  historyContent: {
    padding: 12,
    gap: 6,
  },
  historyCenterLabel: {
    textAlign: 'center',
    color: '#6E7780',
    fontSize: 14,
    paddingVertical: 16,
  },
  historyDivider: {
    height: 1,
    backgroundColor: '#DFE4E8',
    marginBottom: 6,
  },
  historySectionTitle: {
    color: GloColors.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#E4E9EE',
  },
  historyNumber: {
    color: GloColors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  historyMeta: {
    color: GloColors.textSecondary,
    fontSize: 10.5,
    textTransform: 'capitalize',
    marginTop: 2,
  },
  historyTime: {
    color: GloColors.textSecondary,
    fontSize: 10.5,
  },
  historyDuration: {
    color: GloColors.text,
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },

  /* ── Dialpad Pane ── */
  dialpadPane: {
    flex: 1,
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
  },
  phoneStatusRow: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 7,
    backgroundColor: GloColors.blueSoft,
    borderBottomWidth: 1,
    borderBottomColor: '#C5DCF2',
  },
  phoneStatusText: {
    color: GloColors.text,
    fontSize: 10.5,
    fontWeight: '700',
  },
  phoneStatusDest: {
    marginLeft: 'auto',
    color: GloColors.blueDark,
    fontSize: 11,
    fontWeight: '600',
  },
  dialerBody: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: 14,
  },
  addCallBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 14,
    marginBottom: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#FFF7E6',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#F5DCA3',
  },
  addCallBannerText: {
    color: '#7A5910',
    fontSize: 11,
  },
  cancelAddCall: {
    color: GloColors.blue,
    fontSize: 11,
    fontWeight: '700',
  },
  numberEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: GloColors.border,
    paddingBottom: 6,
  },
  numberInput: {
    flex: 1,
    color: GloColors.text,
    fontSize: 18,
    fontWeight: '500',
    paddingVertical: 6,
  },
  deleteGlyph: {
    color: GloColors.textSecondary,
    fontSize: 18,
    paddingHorizontal: 8,
  },
  keypad: {
    width: 224,
    alignSelf: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    rowGap: 10,
    columnGap: 12,
  },
  digitKey: {
    width: 64,
    height: 50,
    borderRadius: 25,
    borderWidth: 1,
    borderColor: '#D2DAE1',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  digitKeyPressed: {
    backgroundColor: GloColors.blueSoft,
    borderColor: GloColors.blue,
  },
  digitText: {
    color: GloColors.blue,
    fontSize: 18,
    fontWeight: '500',
    lineHeight: 20,
  },
  digitLetters: {
    color: GloColors.textMuted,
    fontSize: 7.5,
    fontWeight: '600',
  },
  callButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: GloColors.online,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginTop: 18,
  },
  disabledBtn: {
    opacity: 0.45,
  },
  activeCallControlsBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    gap: 10,
  },
  activeCallBigStatus: {
    color: GloColors.textSecondary,
    fontSize: 13,
    fontWeight: '500',
  },
  activeCallBigNumber: {
    color: GloColors.text,
    fontSize: 22,
    fontWeight: '600',
  },
  demoHint: {
    color: GloColors.textMuted,
    fontSize: 9.5,
    fontWeight: '700',
  },
  callSwitcher: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
  callChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: GloColors.border,
  },
  callChipActive: {
    backgroundColor: GloColors.blueSoft,
    borderColor: GloColors.blue,
  },
  callChipText: {
    color: GloColors.textSecondary,
    fontSize: 11,
  },
  callChipTextActive: {
    color: GloColors.blueDark,
    fontWeight: '600',
  },
  controlGrid: {
    width: '100%',
    maxWidth: 310,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  controlBtn: {
    width: '30%',
    minWidth: 82,
    minHeight: 58,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: GloColors.border,
    backgroundColor: GloColors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  controlBtnActive: {
    backgroundColor: GloColors.blueSoft,
    borderColor: GloColors.blue,
  },
  endCallBtn: {
    backgroundColor: GloColors.danger,
    borderColor: GloColors.danger,
  },
  controlGlyph: {
    color: GloColors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  controlText: {
    color: GloColors.text,
    fontSize: 10.5,
    fontWeight: '600',
  },
  transferModal: {
    width: '100%',
    maxWidth: 310,
    padding: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: GloColors.border,
    backgroundColor: '#FFFFFF',
    gap: 8,
    marginTop: 4,
  },
  transferTitle: {
    color: GloColors.text,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  transferInput: {
    height: 38,
    borderWidth: 1,
    borderColor: GloColors.border,
    borderRadius: 4,
    paddingHorizontal: 10,
    color: GloColors.text,
    fontSize: 13,
  },
  transferActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  transferCancel: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: GloColors.border,
  },
  transferCancelText: {
    color: GloColors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  transferConfirm: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 4,
    backgroundColor: GloColors.blue,
  },
  transferConfirmText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  callError: {
    color: '#B42318',
    fontSize: 11,
    textAlign: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  phoneFooter: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    borderTopWidth: 1,
    borderTopColor: GloColors.borderLight,
    backgroundColor: GloColors.surface,
  },
  footerBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  footerText: {
    color: GloColors.textSecondary,
    fontSize: 10,
    fontWeight: '600',
  },
  footerTextActive: {
    color: GloColors.blue,
  },

  /* ── Right Column ── */
  rightCol: {
    flex: 1,
    gap: 10,
  },
  rightColDesktop: {
    minWidth: 0,
  },
  pillTabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  pillTab: {
    minWidth: 96,
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: GloColors.blue,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillTabActive: {
    backgroundColor: GloColors.blue,
  },
  pillTabText: {
    color: GloColors.blue,
    fontSize: 13.5,
    fontWeight: '500',
  },
  pillTabTextActive: {
    color: '#FFFFFF',
    fontWeight: '600',
  },

  /* ── Table Card ── */
  tableCard: {
    flex: 1,
    minHeight: 480,
    borderWidth: 1,
    borderColor: GloColors.border,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  tableSearchRow: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E5EBF0',
    backgroundColor: '#FFFFFF',
  },
  tableSearchInput: {
    flex: 1,
    height: 32,
    color: GloColors.text,
    fontSize: 13,
  },
  tableHeaderRow: {
    height: 36,
    flexDirection: 'row',
    backgroundColor: GloColors.blueSoft,
    borderBottomWidth: 1,
    borderBottomColor: '#C5DCF2',
  },
  tableHeaderCell: {
    paddingHorizontal: 12,
    justifyContent: 'center',
    borderRightWidth: 1,
    borderRightColor: '#C5DCF2',
  },
  tableHeaderText: {
    color: '#2B343B',
    fontSize: 13,
    fontWeight: '500',
  },
  sortArrow: {
    color: '#5A6772',
    fontSize: 12,
    marginTop: 2,
  },
  tableScroll: {
    flex: 1,
  },
  tableScrollContent: {
    flexGrow: 1,
  },
  tableRow: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    ...(Platform.OS === 'web' ? ({ userSelect: 'none' } as never) : {}),
  },
  tableRowZebra: {
    backgroundColor: GloColors.zebraRow,
  },
  tableRowHover: {
    backgroundColor: GloColors.bluePale,
  },
  tableFillerRow: {
    height: 36,
    backgroundColor: '#FFFFFF',
  },
  tableCell: {
    paddingHorizontal: 12,
    justifyContent: 'center',
    minWidth: 0,
  },
  tableCellText: {
    color: '#2B343B',
    fontSize: 13,
  },
  addQueueBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: '#F8FBFD',
    borderBottomWidth: 1,
    borderBottomColor: '#E5EBF0',
  },
  addQueueInput: {
    flex: 1,
    minWidth: 200,
    height: 32,
    borderWidth: 1,
    borderColor: GloColors.border,
    borderRadius: 4,
    paddingHorizontal: 10,
    backgroundColor: '#FFFFFF',
    color: GloColors.text,
    fontSize: 12.5,
  },
  strategyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  strategyChip: {
    height: 28,
    paddingHorizontal: 9,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: GloColors.border,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
  },
  strategyChipActive: {
    borderColor: GloColors.blue,
    backgroundColor: GloColors.blueSoft,
  },
  strategyChipText: {
    color: GloColors.textSecondary,
    fontSize: 11,
    fontWeight: '500',
  },
  strategyChipTextActive: {
    color: GloColors.blueDark,
    fontWeight: '600',
  },
  addQueueBtn: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: 4,
    backgroundColor: GloColors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addQueueBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  queueErrorText: {
    color: '#B42318',
    fontSize: 11.5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#FEF2F2',
    borderBottomWidth: 1,
    borderBottomColor: '#FECACA',
  },
  deleteQueueBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteQueueBtnText: {
    color: GloColors.textMuted,
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 18,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
  },
  tableEmptyText: {
    color: GloColors.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 26,
  },

  /* ── Shifts Section ── */
  shiftsSection: {
    marginTop: 14,
    borderTopWidth: 1,
    borderTopColor: GloColors.border,
    padding: 14,
    gap: 8,
    backgroundColor: '#FAFBFD',
  },
  shiftsTitle: {
    color: GloColors.blueDark,
    fontSize: 12.5,
    fontWeight: '700',
  },
  shiftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    paddingHorizontal: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5EBF0',
    borderRadius: 4,
  },
  shiftName: {
    color: GloColors.text,
    fontSize: 12.5,
    fontWeight: '600',
  },
  shiftMeta: {
    color: GloColors.textSecondary,
    fontSize: 11,
  },
  shiftStatus: {
    fontSize: 11.5,
    fontWeight: '600',
  },

  /* ── CRM Analytics inside Table Card ── */
  crmContent: {
    padding: 16,
    gap: 12,
  },
  crmRefreshing: {
    color: GloColors.textSecondary,
    fontSize: 11,
  },
  crmError: {
    color: '#B42318',
    fontSize: 12,
    backgroundColor: '#FEF2F2',
    padding: 8,
    borderRadius: 4,
  },
  crmSectionLabel: {
    color: GloColors.blue,
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: 4,
  },
  crmStatRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  crmStatCard: {
    flex: 1,
    minWidth: 105,
    borderWidth: 1,
    borderColor: GloColors.border,
    borderRadius: 6,
    backgroundColor: GloColors.surface,
    padding: 12,
    alignItems: 'center',
    gap: 4,
  },
  crmStatValue: {
    color: GloColors.blue,
    fontSize: 20,
    fontWeight: '700',
  },
  crmStatLabel: {
    color: GloColors.textSecondary,
    fontSize: 11,
    fontWeight: '500',
    textAlign: 'center',
  },
  crmBarChart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 120,
    gap: 8,
    borderWidth: 1,
    borderColor: GloColors.border,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    padding: 14,
    paddingBottom: 28,
  },
  crmBarCol: {
    flex: 1,
    alignItems: 'center',
    height: '100%',
    justifyContent: 'flex-end',
  },
  crmBarCount: {
    color: GloColors.textSecondary,
    fontSize: 10,
    marginBottom: 3,
  },
  crmBarTrack: {
    width: '65%',
    flex: 1,
    backgroundColor: GloColors.blueSoft,
    borderRadius: 3,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  crmBarFill: {
    width: '100%',
    backgroundColor: GloColors.blue,
    borderRadius: 3,
  },
  crmBarLabel: {
    color: GloColors.textSecondary,
    fontSize: 10,
    fontWeight: '600',
    position: 'absolute',
    bottom: -18,
  },
  crmSubTable: {
    borderWidth: 1,
    borderColor: GloColors.border,
    borderRadius: 6,
    overflow: 'hidden',
  },
  crmTopNumRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 10,
    backgroundColor: '#FFFFFF',
  },
  crmTopNumRank: {
    color: GloColors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    width: 24,
  },
  crmTopNumVal: {
    flex: 1,
    color: GloColors.text,
    fontSize: 13,
    fontWeight: '500',
  },
  crmTopNumBadge: {
    backgroundColor: GloColors.blueSoft,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
  },
  crmTopNumBadgeText: {
    color: GloColors.blueDark,
    fontSize: 11,
    fontWeight: '600',
  },
  crmFootnote: {
    color: GloColors.textMuted,
    fontSize: 10.5,
    textAlign: 'center',
    marginTop: 8,
  },
});
