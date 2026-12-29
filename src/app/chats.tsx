import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Linking,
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
import { router } from 'expo-router';
import { AudioModule, RecordingPresets, requestRecordingPermissionsAsync } from 'expo-audio';

import { GloIcon } from '@/components/glocom-icons';
import { GloColors } from '@/constants/theme';
import { useOnlineAgents } from '@/hooks/use-online-agents';
import { useQueues } from '@/hooks/use-queues';
import {
  apiRequest,
  assignConversation,
  deleteChatMessage,
  deleteConversationThread,
  editChatMessage,
  fetchConversationHistory,
  getAssetUrl,
  updateConversationMeta,
  uploadAttachment,
  type ChatMessage,
  type ConversationHistoryItem,
  type ConversationSummary,
  type MessageAttachment,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useChatNotifications } from '@/lib/chat-notifications';

const EMOJIS = [
  '😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '😇',
  '🙂', '😉', '😌', '😍', '🥰', '😘', '😋', '😛', '😜', '🤪',
  '😎', '🤓', '🧐', '🥳', '😏', '😒', '😞', '😔', '😟', '😕',
  '🙁', '😣', '😖', '😫', '😩', '🥺', '😢', '😭', '😤', '😠',
  '😡', '🤯', '😳', '🥵', '🥶', '😱', '😨', '😰', '🤔', '🤗',
  '👍', '👎', '👌', '✌️', '🤞', '👏', '🙌', '🙏', '🤝', '💪',
  '❤️', '💙', '💚', '💯', '🔥', '✨', '⭐', '🎉', '📞', '💬',
];

const AVATAR_PALETTE = ['#C96B78', '#5B8FB9', '#6B9E78', '#B8894D', '#7E6BA8', '#4F9A94'];

function getAvatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '??';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const days = Math.floor(hours / 24);
  return `${days} d ago`;
}

function getDayLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatEventTimestamp(iso: string): string {
  const d = new Date(iso);
  const day = getDayLabel(iso);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${day}, ${time}`;
}

type SelectedFile = {
  fileName: string;
  fileType: string;
  fileSize: number;
  data: string;
};

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function pickFileWeb(): Promise<SelectedFile | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') return resolve(null);
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '*/*';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => {
        resolve({
          fileName: file.name,
          fileType: file.type || 'application/octet-stream',
          fileSize: file.size,
          data: String(reader.result || ''),
        });
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    };
    input.click();
  });
}

function VoiceNotePlayer({ url, isOwn }: { url: string; isOwn: boolean }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (typeof Audio === 'undefined') return;
    const audio = new Audio(url);
    audioRef.current = audio;
    const handleLoaded = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) setDuration(Math.round(audio.duration));
    };
    const handleTime = () => setCurrentTime(Math.round(audio.currentTime));
    const handleEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
    };
    audio.addEventListener('loadedmetadata', handleLoaded);
    audio.addEventListener('timeupdate', handleTime);
    audio.addEventListener('ended', handleEnded);
    return () => {
      audio.pause();
      audio.removeEventListener('loadedmetadata', handleLoaded);
      audio.removeEventListener('timeupdate', handleTime);
      audio.removeEventListener('ended', handleEnded);
    };
  }, [url]);

  const togglePlay = () => {
    if (!audioRef.current) {
      if (Platform.OS !== 'web') void Linking.openURL(url);
      return;
    }
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
    }
  };

  const formatSecs = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;
  const waveformHeights = [40, 70, 30, 90, 60, 100, 45, 80, 55, 95, 35, 75, 50, 85, 65, 30, 90, 45, 70, 40];

  return (
    <View style={[styles.voicePlayerCard, isOwn ? styles.ownVoiceCard : styles.otherVoiceCard]}>
      <Pressable onPress={togglePlay} style={[styles.playBtn, isOwn ? styles.ownPlayBtn : styles.otherPlayBtn]}>
        <Text style={[styles.playBtnText, isOwn ? styles.ownPlayBtnText : styles.otherPlayBtnText]}>
          {isPlaying ? '⏸' : '▶'}
        </Text>
      </Pressable>
      <View style={styles.voiceProgressCol}>
        <View style={styles.waveformContainer}>
          {waveformHeights.map((h, i) => (
            <View
              key={i}
              style={[
                styles.waveformBar,
                { height: (h / 100) * 16 + 4 },
                isOwn
                  ? (i / waveformHeights.length) * 100 <= progress
                    ? styles.ownWaveFilled
                    : styles.ownWaveEmpty
                  : (i / waveformHeights.length) * 100 <= progress
                  ? styles.otherWaveFilled
                  : styles.otherWaveEmpty,
              ]}
            />
          ))}
        </View>
        <View style={styles.voiceTimeRow}>
          <Text style={[styles.voiceTimeText, isOwn && styles.ownVoiceTime]}>
            {formatSecs(currentTime)} / {duration > 0 ? formatSecs(duration) : '0:00'}
          </Text>
          <Text style={[styles.voiceLabel, isOwn && styles.ownVoiceTime]}>Voice note</Text>
        </View>
      </View>
    </View>
  );
}

export default function ChatsScreen() {
  const { user, token } = useAuth();
  const { agents } = useOnlineAgents();
  const { queues } = useQueues();
  const {
    selectedConversationId,
    setSelectedConversationId,
    markRead,
    conversations,
    refreshConversations,
  } = useChatNotifications();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = width >= 780;
  const showRightPanel = width >= 1100;

  const [message, setMessage] = useState('');
  const [privateMode, setPrivateMode] = useState(false);
  const [selectedAttachment, setSelectedAttachment] = useState<SelectedFile | null>(null);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  // Team directory picker for starting internal chats
  const [showTeamPicker, setShowTeamPicker] = useState(false);

  // Edit Subject / Status / Transfer state
  const [editingSubject, setEditingSubject] = useState(false);
  const [subjectDraft, setSubjectDraft] = useState('');
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferAgentId, setTransferAgentId] = useState('');
  const [transferQueue, setTransferQueue] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);

  // History card state
  const [history, setHistory] = useState<ConversationHistoryItem[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [showHistorySearch, setShowHistorySearch] = useState(false);

  // Edit & Delete message state
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [deletingConversation, setDeletingConversation] = useState(false);

  // Voice note recording state
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const nativeRecorderRef = useRef<any>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const messageScrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);

  const [activeId, setActiveId] = useState(selectedConversationId || '');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 2800);
  };

  useEffect(() => {
    if (selectedConversationId && selectedConversationId !== activeId) {
      setActiveId(selectedConversationId);
    }
  }, [selectedConversationId]);

  useEffect(() => {
    if (wide && !activeId && conversations.length > 0) {
      setActiveId(conversations[0]?.id || '');
    }
  }, [conversations, activeId, wide]);

  useEffect(() => {
    if (activeId && token) {
      void markRead(activeId);
    }
  }, [activeId, token]);

  useEffect(() => {
    if (!token || !activeId) {
      setMessages([]);
      setHistory([]);
      return;
    }
    let active = true;
    const refreshMsgs = async () => {
      try {
        const result = await apiRequest<ChatMessage[]>(`/api/conversations/${activeId}/messages`, {}, token);
        if (active) setMessages(result);
      } catch (requestError) {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Unable to load messages.');
      }
    };
    const refreshHist = async () => {
      try {
        const result = await fetchConversationHistory(activeId, token);
        if (active) setHistory(result);
      } catch {}
    };
    void refreshMsgs();
    void refreshHist();
    const interval = setInterval(() => {
      void refreshMsgs();
    }, 3_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [activeId, token]);

  const { myChats, unassignedChats } = useMemo(() => {
    const mine: ConversationSummary[] = [];
    const unassigned: ConversationSummary[] = [];
    for (const conv of conversations) {
      const isWhatsApp = conv.channel === 'whatsapp';
      const isUnassigned = isWhatsApp && (!conv.assignedAgentId || conv.status === 'waiting');
      if (isUnassigned) {
        unassigned.push(conv);
      } else if (
        conv.assignedAgentId === user?.id ||
        !isWhatsApp ||
        user?.role === 'supervisor'
      ) {
        mine.push(conv);
      }
    }
    return { myChats: mine, unassignedChats: unassigned };
  }, [conversations, user?.id, user?.role]);

  const selected = conversations.find((c) => c.id === activeId);
  const otherParticipant = selected?.participants.find((p) => (p.id ?? p._id) !== user?.id);
  const selectedName = selected
    ? selected.channel === 'whatsapp'
      ? selected.contactName || selected.contactAddress || 'WhatsApp customer'
      : otherParticipant?.displayName || 'Conversation'
    : '';
  const selectedAddress = selected?.channel === 'whatsapp' ? selected.contactAddress || '' : '';
  const isSupervisor = user?.role === 'supervisor';
  const onlineAgents = useMemo(() => agents.filter((a) => a.online), [agents]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return history;
    return history.filter((h) => h.subject.toLowerCase().includes(q));
  }, [history, historySearch]);

  async function startConversation(agentId: string) {
    if (!token) return;
    try {
      const conversation = await apiRequest<ConversationSummary>(
        '/api/conversations',
        { method: 'POST', body: JSON.stringify({ userId: agentId }) },
        token
      );
      setSelectedConversationId(conversation.id);
      setActiveId(conversation.id);
      setShowTeamPicker(false);
      void refreshConversations();
      setError('');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to start a conversation.');
    }
  }

  async function handleSaveSubject() {
    if (!token || !activeId) return;
    try {
      await updateConversationMeta(activeId, { subject: subjectDraft.trim() }, token);
      setEditingSubject(false);
      void refreshConversations();
      showToast('Subject updated');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update subject.');
    }
  }

  async function handleChangeStatus(status: 'waiting' | 'assigned' | 'closed') {
    if (!token || !activeId) return;
    setStatusMenuOpen(false);
    try {
      await updateConversationMeta(activeId, { status }, token);
      void refreshConversations();
      const updatedMsgs = await apiRequest<ChatMessage[]>(`/api/conversations/${activeId}/messages`, {}, token);
      setMessages(updatedMsgs);
      showToast(`Status changed to ${status === 'waiting' ? 'Open' : status}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update status.');
    }
  }

  async function handleClaimToSelf() {
    if (!token || !activeId || !user?.id) return;
    setTransferBusy(true);
    try {
      await assignConversation(activeId, { targetAgentId: user.id }, token);
      void refreshConversations();
      const updatedMsgs = await apiRequest<ChatMessage[]>(`/api/conversations/${activeId}/messages`, {}, token);
      setMessages(updatedMsgs);
      showToast('Assigned to you');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not claim chat.');
    } finally {
      setTransferBusy(false);
    }
  }

  async function handleConfirmTransfer() {
    if (!token || !activeId) return;
    setTransferBusy(true);
    try {
      await assignConversation(
        activeId,
        {
          targetAgentId: transferAgentId === '__unassigned__' ? null : transferAgentId || undefined,
          queueName: transferQueue || undefined,
        },
        token
      );
      setTransferOpen(false);
      setTransferAgentId('');
      setTransferQueue('');
      void refreshConversations();
      const updatedMsgs = await apiRequest<ChatMessage[]>(`/api/conversations/${activeId}/messages`, {}, token);
      setMessages(updatedMsgs);
      showToast('Conversation transferred');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not transfer chat.');
    } finally {
      setTransferBusy(false);
    }
  }

  async function handlePickAttachment() {
    try {
      const file = await pickFileWeb();
      if (file) {
        setSelectedAttachment(file);
        setShowEmojiPicker(false);
        setEditingMessageId(null);
      }
    } catch (pickerError) {
      setError(pickerError instanceof Error ? pickerError.message : 'Could not pick file.');
    }
  }

  async function startVoiceRecording() {
    try {
      if (Platform.OS !== 'web') {
        const permission = await requestRecordingPermissionsAsync();
        if (!permission.granted) {
          setError('Microphone permission denied.');
          return;
        }
        const recorder = new AudioModule.AudioRecorder(RecordingPresets.HIGH_QUALITY);
        nativeRecorderRef.current = recorder;
        recorder.record();
      } else {
        if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
          setError('Voice recording is not supported in this browser.');
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;
        audioChunksRef.current = [];
        recorder.ondataavailable = (event) => {
          if (event.data.size > 0) audioChunksRef.current.push(event.data);
        };
        recorder.start(100);
      }
      setRecordingVoice(true);
      setRecordingDuration(0);
      setShowEmojiPicker(false);
      setEditingMessageId(null);
      setError('');
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      recordTimerRef.current = setInterval(() => setRecordingDuration((p) => p + 1), 1000);
    } catch (err: unknown) {
      const errorObj = err as { message?: string };
      setError(errorObj?.message || 'Microphone permission denied.');
    }
  }

  function cancelVoiceRecording() {
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    if (nativeRecorderRef.current) {
      try { void nativeRecorderRef.current.stop(); } catch {}
      nativeRecorderRef.current = null;
    }
    if (mediaRecorderRef.current) {
      try {
        mediaRecorderRef.current.stream?.getTracks().forEach((track) => track.stop());
        mediaRecorderRef.current.stop();
      } catch {}
      mediaRecorderRef.current = null;
    }
    setRecordingVoice(false);
    setRecordingDuration(0);
    audioChunksRef.current = [];
  }

  async function stopAndSendVoiceRecording() {
    if ((!mediaRecorderRef.current && !nativeRecorderRef.current) || !token || !activeId) return;
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);

    if (Platform.OS !== 'web' && nativeRecorderRef.current) {
      const recorder = nativeRecorderRef.current;
      nativeRecorderRef.current = null;
      try {
        await recorder.stop();
        const uri = recorder.uri;
        if (!uri) { setRecordingVoice(false); return; }
        setSending(true);
        setUploadingAttachment(true);
        const fileResponse = await fetch(uri);
        const blob = await fileResponse.blob();
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const uploaded = await uploadAttachment(
              { fileName: `voice_${Date.now()}.m4a`, fileType: 'audio/m4a', data: String(reader.result || '') },
              token
            );
            const saved = await apiRequest<ChatMessage>(
              `/api/conversations/${activeId}/messages`,
              { method: 'POST', body: JSON.stringify({ text: '', isPrivate: privateMode, attachment: uploaded }) },
              token
            );
            setMessages((current) => [...current, saved]);
            void refreshConversations();
          } catch (sendErr) {
            setError(sendErr instanceof Error ? sendErr.message : 'Could not send voice note.');
          } finally {
            setSending(false);
            setUploadingAttachment(false);
            setRecordingVoice(false);
            setRecordingDuration(0);
          }
        };
        reader.readAsDataURL(blob);
      } catch {
        setSending(false);
        setUploadingAttachment(false);
        setRecordingVoice(false);
        setRecordingDuration(0);
      }
      return;
    }

    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    mediaRecorderRef.current = null;
    recorder.onstop = () => {
      try { recorder.stream?.getTracks().forEach((track) => track.stop()); } catch {}
      const mimeType = recorder.mimeType || 'audio/webm';
      const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
      if (audioBlob.size === 0) { setRecordingVoice(false); return; }
      setSending(true);
      setUploadingAttachment(true);
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const ext = mimeType.includes('ogg') ? '.ogg' : mimeType.includes('mp4') ? '.mp4' : '.webm';
          const uploaded = await uploadAttachment(
            { fileName: `voice_${Date.now()}${ext}`, fileType: mimeType, data: String(reader.result || '') },
            token
          );
          const saved = await apiRequest<ChatMessage>(
            `/api/conversations/${activeId}/messages`,
            { method: 'POST', body: JSON.stringify({ text: '', isPrivate: privateMode, attachment: uploaded }) },
            token
          );
          setMessages((current) => [...current, saved]);
          void refreshConversations();
        } catch (sendErr) {
          setError(sendErr instanceof Error ? sendErr.message : 'Could not send voice note.');
        } finally {
          setSending(false);
          setUploadingAttachment(false);
          setRecordingVoice(false);
          setRecordingDuration(0);
          audioChunksRef.current = [];
        }
      };
      reader.readAsDataURL(audioBlob);
    };
    try { recorder.stop(); } catch { setRecordingVoice(false); }
  }

  async function handleSaveEdit() {
    const text = message.trim();
    if (!token || !activeId || !editingMessageId || !text || sending) return;
    setSending(true);
    setError('');
    try {
      const updated = await editChatMessage(activeId, editingMessageId, text, token);
      setMessages((current) =>
        current.map((msg) =>
          msg.id === editingMessageId ? { ...msg, text: updated.text, isEdited: true, editedAt: updated.editedAt } : msg
        )
      );
      setEditingMessageId(null);
      setMessage('');
      void refreshConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not edit message.');
    } finally {
      setSending(false);
    }
  }

  async function handleDeleteMessage(messageId: string) {
    if (!token || !activeId || deletingMessageId) return;
    if (Platform.OS === 'web' && typeof window !== 'undefined' && !window.confirm('Delete this message?')) return;
    setDeletingMessageId(messageId);
    try {
      await deleteChatMessage(activeId, messageId, token);
      setMessages((current) =>
        current.map((msg) =>
          msg.id === messageId ? { ...msg, isDeleted: true, text: 'This message was deleted', attachment: null } : msg
        )
      );
      void refreshConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete message.');
    } finally {
      setDeletingMessageId(null);
    }
  }

  async function handleDeleteConversation() {
    if (!token || !activeId || deletingConversation) return;
    if (Platform.OS === 'web' && typeof window !== 'undefined' && !window.confirm('Delete this entire conversation?')) return;
    setDeletingConversation(true);
    try {
      await deleteConversationThread(activeId, token);
      setActiveId('');
      setSelectedConversationId('');
      setMessages([]);
      void refreshConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete conversation.');
    } finally {
      setDeletingConversation(false);
    }
  }

  async function sendMessage() {
    if (editingMessageId) {
      await handleSaveEdit();
      return;
    }
    const text = message.trim();
    if (!token || !activeId || (!text && !selectedAttachment) || sending) return;
    setSending(true);
    setError('');
    try {
      let uploaded: MessageAttachment | null = null;
      if (selectedAttachment) {
        setUploadingAttachment(true);
        uploaded = await uploadAttachment(
          { fileName: selectedAttachment.fileName, fileType: selectedAttachment.fileType, data: selectedAttachment.data },
          token
        );
      }
      const saved = await apiRequest<ChatMessage>(
        `/api/conversations/${activeId}/messages`,
        { method: 'POST', body: JSON.stringify({ text, isPrivate: privateMode, attachment: uploaded }) },
        token
      );
      setMessages((current) => [...current, saved]);
      setMessage('');
      setSelectedAttachment(null);
      setShowEmojiPicker(false);
      void refreshConversations();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Message could not be sent.');
    } finally {
      setSending(false);
      setUploadingAttachment(false);
    }
  }

  function renderConversationCard(conversation: ConversationSummary) {
    const participant = conversation.participants.find((item) => (item.id ?? item._id) !== user?.id);
    const isWhatsApp = conversation.channel === 'whatsapp';
    const name = isWhatsApp
      ? conversation.contactName || conversation.contactAddress || 'WhatsApp customer'
      : participant?.displayName || 'Conversation';
    const isSelected = activeId === conversation.id;
    const isUnread = Boolean(conversation.unread);

    return (
      <Pressable
        key={conversation.id}
        onPress={() => {
          setActiveId(conversation.id);
          setSelectedConversationId(conversation.id);
          setTransferOpen(false);
          setStatusMenuOpen(false);
          setEditingSubject(false);
          void markRead(conversation.id);
        }}
        style={[
          styles.convItem,
          isSelected && styles.convItemSelected,
        ]}>
        <View style={styles.convAvatarWrap}>
          <View style={[styles.convAvatar, { backgroundColor: getAvatarColor(name) }]}>
            <Text style={styles.convAvatarText}>{getInitials(name)}</Text>
          </View>
          {isWhatsApp && (
            <View style={styles.waCornerBadge}>
              <Text style={styles.waCornerGlyph}>W</Text>
            </View>
          )}
        </View>

        <View style={styles.convBody}>
          <View style={styles.convTopLine}>
            <Text numberOfLines={1} style={[styles.convName, isUnread && styles.convNameBold]}>
              {name}
            </Text>
            <Text style={styles.convTime}>{formatRelativeTime(conversation.lastMessageAt)}</Text>
          </View>
          <Text numberOfLines={1} style={styles.convSubject}>
            {conversation.subject || conversation.lastMessageText || 'No messages yet'}
          </Text>
          <View style={styles.convBottomLine}>
            <Text numberOfLines={1} style={[styles.convPreview, isUnread && styles.convPreviewBold]}>
              {conversation.lastMessageText || 'Waiting for message…'}
            </Text>
            {Boolean(conversation.queueName) && (
              <Text numberOfLines={1} style={styles.convQueueTag}>
                {conversation.queueName}
              </Text>
            )}
          </View>
        </View>

        {isUnread && <View style={styles.unreadDot} />}
      </Pressable>
    );
  }

  const showLeftPane = wide || !activeId;
  const statusLabel =
    selected?.status === 'closed'
      ? 'Closed'
      : selected?.status === 'assigned'
      ? 'Open'
      : 'Open';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={[styles.grid, wide && styles.gridWide, !wide && { paddingBottom: 68 + insets.bottom }]}>
        {/* ══════════════ LEFT COLUMN: My Chats + Unassigned Chats ══════════════ */}
        {showLeftPane && (
          <View style={[styles.leftCol, wide && styles.leftColWide]}>
            {/* My Chats Card */}
            <View style={styles.sideCard}>
              <View style={styles.sideCardHeader}>
                <View>
                  <Text style={styles.sideCardTitle}>My Chats</Text>
                  <Text style={styles.sideCardCount}>{myChats.length} total</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Start internal chat with agent"
                  onPress={() => setShowTeamPicker((v) => !v)}
                  style={styles.newChatBtn}>
                  <Text style={styles.newChatBtnText}>{showTeamPicker ? 'Close' : '+ Team'}</Text>
                </Pressable>
              </View>

              {showTeamPicker && (
                <ScrollView style={styles.teamPicker} nestedScrollEnabled>
                  {agents.length === 0 ? (
                    <Text style={styles.emptySmall}>No agents registered yet.</Text>
                  ) : (
                    agents.map((ag) => (
                      <Pressable
                        key={ag.id}
                        onPress={() => { void startConversation(ag.id); }}
                        style={styles.teamPickerRow}>
                        <View
                          style={[
                            styles.dot,
                            { backgroundColor: ag.online ? GloColors.online : GloColors.offline },
                          ]}
                        />
                        <Text numberOfLines={1} style={styles.teamPickerName}>{ag.displayName}</Text>
                        <Text style={styles.teamPickerStatus}>{ag.online ? 'Online' : 'Offline'}</Text>
                      </Pressable>
                    ))
                  )}
                </ScrollView>
              )}

              <ScrollView style={styles.sideList}>
                {myChats.length === 0 ? (
                  <Text style={styles.emptySmall}>No active chats assigned to you.</Text>
                ) : (
                  myChats.map(renderConversationCard)
                )}
              </ScrollView>
            </View>

            {/* Unassigned Chats Card */}
            <View style={[styles.sideCard, styles.unassignedCard]}>
              <View style={styles.sideCardHeader}>
                <View>
                  <Text style={styles.sideCardTitle}>Unassigned Chats</Text>
                  <Text style={styles.sideCardCount}>{unassignedChats.length} total</Text>
                </View>
                {unassignedChats.length > 0 && (
                  <View style={styles.unassignedCountBadge}>
                    <Text style={styles.unassignedCountText}>{unassignedChats.length}</Text>
                  </View>
                )}
              </View>

              <ScrollView style={styles.sideList}>
                {unassignedChats.length === 0 ? (
                  <View style={styles.emptyCenter}>
                    <Text style={styles.emptySmall}>No unassigned chats</Text>
                  </View>
                ) : (
                  unassignedChats.map(renderConversationCard)
                )}
              </ScrollView>
            </View>
          </View>
        )}

        {/* ══════════════ CENTER COLUMN: Active Conversation Thread ══════════════ */}
        {activeId && selected ? (
          <View style={styles.centerCard}>
            {/* Header */}
            <View style={styles.threadHeader}>
              {!wide && (
                <Pressable onPress={() => { setActiveId(''); setSelectedConversationId(''); }} style={styles.backBtn}>
                  <Text style={styles.backText}>←</Text>
                </Pressable>
              )}

              <View style={styles.subjectBlock}>
                {editingSubject ? (
                  <View style={styles.subjectEditRow}>
                    <TextInput
                      value={subjectDraft}
                      onChangeText={setSubjectDraft}
                      onSubmitEditing={() => { void handleSaveSubject(); }}
                      placeholder="Enter subject"
                      style={styles.subjectInput}
                      autoFocus
                    />
                    <Pressable onPress={() => { void handleSaveSubject(); }} style={styles.subjectSaveBtn}>
                      <Text style={styles.subjectSaveText}>Save</Text>
                    </Pressable>
                    <Pressable onPress={() => setEditingSubject(false)}>
                      <Text style={styles.subjectCancelText}>✕</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={styles.subjectLine}>
                    <Text style={styles.subjectLabel}>Subject:</Text>
                    <Text numberOfLines={1} style={styles.subjectText}>
                      {selected.subject || selected.lastMessageText || 'Inquiry'}
                    </Text>
                    <Pressable
                      accessibilityLabel="Edit subject"
                      onPress={() => {
                        setSubjectDraft(selected.subject || '');
                        setEditingSubject(true);
                      }}>
                      <Text style={styles.editPencil}>✎</Text>
                    </Pressable>
                  </View>
                )}
                <Text style={styles.ticketIdText}>
                  Ticket ID: {selected.ticketId || '—'}
                  {selected.assignedAgentName ? ` · Assigned to ${selected.assignedAgentName}` : selected.channel === 'whatsapp' ? ' · Unassigned' : ''}
                </Text>
              </View>

              {/* Status Dropdown */}
              <View style={styles.statusWrap}>
                <Pressable
                  onPress={() => setStatusMenuOpen((v) => !v)}
                  style={styles.statusPill}>
                  <View
                    style={[
                      styles.statusRing,
                      selected.status === 'closed' && { borderColor: GloColors.textSecondary, backgroundColor: GloColors.textSecondary },
                    ]}
                  />
                  <Text style={styles.statusPillText}>{statusLabel}</Text>
                  <GloIcon name="chevronDown" size={14} color={GloColors.textSecondary} />
                </Pressable>
                {statusMenuOpen && (
                  <View style={styles.statusMenu}>
                    <Pressable onPress={() => { void handleChangeStatus('assigned'); }} style={styles.statusMenuItem}>
                      <Text style={styles.statusMenuText}>Open (Assigned)</Text>
                    </Pressable>
                    <Pressable onPress={() => { void handleChangeStatus('waiting'); }} style={styles.statusMenuItem}>
                      <Text style={styles.statusMenuText}>Unassigned</Text>
                    </Pressable>
                    <Pressable onPress={() => { void handleChangeStatus('closed'); }} style={styles.statusMenuItem}>
                      <Text style={styles.statusMenuText}>Closed</Text>
                    </Pressable>
                    <Pressable onPress={() => { setStatusMenuOpen(false); void handleDeleteConversation(); }} style={[styles.statusMenuItem, styles.statusMenuDanger]}>
                      <Text style={styles.statusMenuDangerText}>Delete Chat</Text>
                    </Pressable>
                  </View>
                )}
              </View>

              {/* Transfer / Assign Button */}
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setTransferOpen((v) => !v);
                  setTransferAgentId(selected.assignedAgentId || '');
                  setTransferQueue(selected.queueName || '');
                }}
                style={styles.transferBtn}>
                <Text style={styles.transferBtnText}>Transfer</Text>
              </Pressable>
            </View>

            {/* Transfer / Assign to Online Agent Panel */}
            {transferOpen && (
              <View style={styles.transferBar}>
                <Text style={styles.transferTitle}>
                  {isSupervisor
                    ? 'Assign inquiry to an online agent or queue'
                    : 'Transfer inquiry to another agent or queue'}
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                  <Pressable
                    onPress={() => setTransferAgentId('__unassigned__')}
                    style={[styles.pickChip, transferAgentId === '__unassigned__' && styles.pickChipActive]}>
                    <Text style={styles.pickChipText}>Move to Unassigned</Text>
                  </Pressable>
                  {(onlineAgents.length > 0 ? onlineAgents : agents).map((ag) => (
                    <Pressable
                      key={ag.id}
                      onPress={() => setTransferAgentId(ag.id)}
                      style={[styles.pickChip, transferAgentId === ag.id && styles.pickChipActive]}>
                      <View
                        style={[
                          styles.dot,
                          { backgroundColor: ag.online ? GloColors.online : GloColors.offline },
                        ]}
                      />
                      <Text style={styles.pickChipText}>
                        {ag.displayName} {ag.agentId ? `(${ag.agentId})` : ''}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>

                {queues.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                    <Text style={styles.chipGroupLabel}>Queue:</Text>
                    {queues.map((q) => (
                      <Pressable
                        key={q.id}
                        onPress={() => setTransferQueue((cur) => (cur === q.name ? '' : q.name))}
                        style={[styles.pickChip, transferQueue === q.name && styles.pickChipActive]}>
                        <Text style={styles.pickChipText}>{q.name}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                )}

                <View style={styles.transferActions}>
                  <Pressable onPress={() => setTransferOpen(false)} style={styles.transferCancelBtn}>
                    <Text style={styles.transferCancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    disabled={transferBusy}
                    onPress={() => { void handleConfirmTransfer(); }}
                    style={styles.transferConfirmBtn}>
                    <Text style={styles.transferConfirmText}>
                      {transferBusy ? 'Transferring…' : 'Confirm Transfer'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}

            {!!toast && <Text style={styles.toastBanner}>{toast}</Text>}

            {/* Messages Timeline */}
            <ScrollView
              ref={messageScrollRef}
              onContentSizeChange={() => messageScrollRef.current?.scrollToEnd({ animated: false })}
              contentContainerStyle={styles.messageList}>
              {messages.length === 0 ? (
                <View style={styles.emptyCenter}>
                  <Text style={styles.emptyTitle}>No messages yet</Text>
                  <Text style={styles.emptySmall}>
                    {selected.channel === 'whatsapp'
                      ? 'Inbound WhatsApp messages will appear here. Reply directly or toggle Private for internal notes.'
                      : 'Send a message to start the conversation.'}
                  </Text>
                </View>
              ) : (
                messages.map((item, idx) => {
                  const prev = messages[idx - 1];
                  const dayLabel = getDayLabel(item.createdAt);
                  const showDayDivider = !prev || getDayLabel(prev.createdAt) !== dayLabel;

                  // Real system event timeline entry
                  if (item.direction === 'system') {
                    return (
                      <View key={item.id}>
                        {showDayDivider && (
                          <View style={styles.dayDivider}>
                            <View style={styles.dayLine} />
                            <Text style={styles.dayText}>{dayLabel}</Text>
                            <View style={styles.dayLine} />
                          </View>
                        )}
                        <Text style={styles.systemEvent}>
                          {item.text} ({formatEventTimestamp(item.createdAt)})
                        </Text>
                      </View>
                    );
                  }

                  const ownMessage = item.direction === 'outbound' || item.senderId === user?.id;
                  const isPrivate = Boolean(item.isPrivate);
                  const isImage = item.attachment?.fileType?.startsWith('image/');
                  const isAudio =
                    item.attachment?.fileType?.startsWith('audio/') ||
                    item.attachment?.fileName?.toLowerCase().endsWith('.ogg') ||
                    item.attachment?.fileName?.toLowerCase().endsWith('.webm') ||
                    item.attachment?.fileName?.toLowerCase().endsWith('.mp3') ||
                    item.attachment?.fileName?.toLowerCase().endsWith('.m4a');
                  const hasAttachment = Boolean(item.attachment?.url);

                  return (
                    <View key={item.id}>
                      {showDayDivider && (
                        <View style={styles.dayDivider}>
                          <View style={styles.dayLine} />
                          <Text style={styles.dayText}>{dayLabel}</Text>
                          <View style={styles.dayLine} />
                        </View>
                      )}

                      <View style={[styles.msgRow, ownMessage && styles.msgRowOwn]}>
                        <View style={styles.msgCol}>
                          {(isPrivate || !ownMessage) && !item.isDeleted && (
                            <Text style={[styles.msgSenderLabel, ownMessage && { textAlign: 'right' }]}>
                              {item.senderName}
                              {isPrivate ? ' | Private 🔒' : ''}
                            </Text>
                          )}

                          <View style={[styles.msgWithAvatar, ownMessage && styles.msgWithAvatarOwn]}>
                            <View
                              style={[
                                styles.bubble,
                                isPrivate
                                  ? styles.privateBubble
                                  : ownMessage
                                  ? styles.ownBubble
                                  : styles.otherBubble,
                                item.isDeleted && styles.deletedBubble,
                              ]}>
                              {item.isDeleted ? (
                                <Text style={[styles.deletedText, ownMessage && !isPrivate && { color: '#475569' }]}>
                                  This message was deleted
                                </Text>
                              ) : (
                                <>
                                  {hasAttachment && isImage && item.attachment && (
                                    <Pressable
                                      onPress={() => {
                                        const url = getAssetUrl(item.attachment!.url);
                                        if (Platform.OS === 'web' && typeof window !== 'undefined') window.open(url, '_blank');
                                        else void Linking.openURL(url);
                                      }}>
                                      <Image source={{ uri: getAssetUrl(item.attachment.url) }} style={styles.imageAttachment} resizeMode="cover" />
                                    </Pressable>
                                  )}
                                  {hasAttachment && isAudio && item.attachment && (
                                    <VoiceNotePlayer url={getAssetUrl(item.attachment.url)} isOwn={ownMessage || isPrivate} />
                                  )}
                                  {hasAttachment && !isImage && !isAudio && item.attachment && (
                                    <Pressable
                                      onPress={() => {
                                        const url = getAssetUrl(item.attachment!.url);
                                        if (Platform.OS === 'web' && typeof window !== 'undefined') window.open(url, '_blank');
                                        else void Linking.openURL(url);
                                      }}
                                      style={[styles.fileCard, (ownMessage || isPrivate) ? styles.ownFileCard : styles.otherFileCard]}>
                                      <Text style={{ fontSize: 18 }}>📄</Text>
                                      <View style={{ flex: 1 }}>
                                        <Text numberOfLines={1} style={[styles.fileName, (ownMessage || isPrivate) && { color: '#FFFFFF' }]}>
                                          {item.attachment.fileName}
                                        </Text>
                                        <Text style={[styles.fileMeta, (ownMessage || isPrivate) && { color: '#DCE8F5' }]}>
                                          {formatFileSize(item.attachment.fileSize) || 'File'}
                                        </Text>
                                      </View>
                                    </Pressable>
                                  )}
                                  {!!item.text && (
                                    <Text style={[styles.msgText, (ownMessage || isPrivate) && styles.msgTextLight]}>
                                      {item.text}
                                    </Text>
                                  )}
                                </>
                              )}

                              <View style={styles.bubbleMeta}>
                                {item.isEdited && !item.isDeleted && (
                                  <Text style={[styles.metaTime, (ownMessage || isPrivate) && styles.metaTimeLight]}>
                                    edited
                                  </Text>
                                )}
                                <Text style={[styles.metaTime, (ownMessage || isPrivate) && styles.metaTimeLight]}>
                                  {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                  {ownMessage ? ' ✓' : ''}
                                </Text>
                              </View>
                            </View>

                            {ownMessage && (
                              <View style={styles.miniAvatar}>
                                <GloIcon name="userSilhouette" size={18} color="#7A838C" />
                              </View>
                            )}
                          </View>

                          {ownMessage && !item.isDeleted && (
                            <View style={styles.msgActions}>
                              {Boolean(item.text && !isAudio) && (
                                <Pressable
                                  onPress={() => {
                                    setEditingMessageId(item.id);
                                    setMessage(item.text);
                                    setSelectedAttachment(null);
                                  }}>
                                  <Text style={styles.msgActionLink}>Edit</Text>
                                </Pressable>
                              )}
                              <Pressable
                                disabled={deletingMessageId === item.id}
                                onPress={() => { void handleDeleteMessage(item.id); }}>
                                <Text style={[styles.msgActionLink, { color: GloColors.danger }]}>Delete</Text>
                              </Pressable>
                            </View>
                          )}
                        </View>
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>

            {!!error && <Text style={styles.composerError}>{error}</Text>}

            {/* Unassigned Quick Claim Banner */}
            {selected.channel === 'whatsapp' && (!selected.assignedAgentId || selected.status === 'waiting') && (
              <View style={styles.claimBanner}>
                <Text style={styles.claimBannerText}>
                  This inquiry is unassigned.
                </Text>
                <Pressable disabled={transferBusy} onPress={() => { void handleClaimToSelf(); }} style={styles.claimBtn}>
                  <Text style={styles.claimBtnText}>Assign to me</Text>
                </Pressable>
                {isSupervisor && (
                  <Pressable onPress={() => setTransferOpen(true)} style={styles.claimOutlineBtn}>
                    <Text style={styles.claimOutlineBtnText}>Assign to Online Agent</Text>
                  </Pressable>
                )}
              </View>
            )}

            {/* Selected Attachment Preview */}
            {selectedAttachment && (
              <View style={styles.attachmentBar}>
                <Text numberOfLines={1} style={styles.attachmentName}>
                  📎 {selectedAttachment.fileName} ({formatFileSize(selectedAttachment.fileSize)})
                </Text>
                <Pressable onPress={() => setSelectedAttachment(null)}>
                  <Text style={{ color: GloColors.danger, fontWeight: '700' }}>✕</Text>
                </Pressable>
              </View>
            )}

            {/* Editing Banner */}
            {editingMessageId && (
              <View style={styles.editingBanner}>
                <Text style={styles.editingText}>Editing message</Text>
                <Pressable onPress={() => { setEditingMessageId(null); setMessage(''); }}>
                  <Text style={styles.editingCancel}>Cancel</Text>
                </Pressable>
              </View>
            )}

            {/* Emoji Picker */}
            {showEmojiPicker && (
              <View style={styles.emojiBox}>
                <ScrollView contentContainerStyle={styles.emojiGrid}>
                  {EMOJIS.map((emoji, i) => (
                    <Pressable key={i} onPress={() => setMessage((p) => p + emoji)} style={styles.emojiBtn}>
                      <Text style={{ fontSize: 20 }}>{emoji}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* Composer Bar with Private Mode Toggle (matching screenshot!) */}
            {recordingVoice ? (
              <View style={styles.recordingBar}>
                <View style={styles.redDot} />
                <Text style={styles.recordingText}>
                  Recording… {Math.floor(recordingDuration / 60)}:{String(recordingDuration % 60).padStart(2, '0')}
                </Text>
                <Pressable onPress={cancelVoiceRecording} style={styles.cancelRecBtn}>
                  <Text style={styles.cancelRecText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={() => { void stopAndSendVoiceRecording(); }} style={styles.sendRecBtn}>
                  <Text style={styles.sendRecText}>Send</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.composerRow}>
                <View style={[styles.composerBox, privateMode && styles.composerBoxPrivate]}>
                  <TextInput
                    accessibilityLabel="Message"
                    value={message}
                    onChangeText={setMessage}
                    onSubmitEditing={() => { void sendMessage(); }}
                    placeholder={
                      editingMessageId
                        ? 'Edit your message…'
                        : privateMode
                        ? 'Private messages will be visible to you and supervisor only...'
                        : 'Write a message...'
                    }
                    placeholderTextColor={privateMode ? '#C7D2DE' : '#9AA5AF'}
                    style={[
                      styles.composerInput,
                      privateMode && { color: '#FFFFFF' },
                      Platform.OS === 'web' && ({ outlineStyle: 'none' } as never),
                    ]}
                  />
                  <Pressable onPress={() => setShowEmojiPicker((v) => !v)} style={styles.iconBtn}>
                    <Text style={{ fontSize: 16 }}>☺</Text>
                  </Pressable>
                  {!editingMessageId && (
                    <Pressable onPress={() => { void handlePickAttachment(); }} style={styles.iconBtn}>
                      <Text style={{ fontSize: 15 }}>📎</Text>
                    </Pressable>
                  )}
                  {!editingMessageId && (
                    <Pressable onPress={() => { void startVoiceRecording(); }} style={styles.iconBtn}>
                      <Text style={{ fontSize: 14 }}>🎙</Text>
                    </Pressable>
                  )}
                </View>

                {/* Private Toggle Switch (matches screenshot blue pill switch!) */}
                <Pressable
                  accessibilityRole="switch"
                  accessibilityLabel="Toggle private internal note"
                  onPress={() => setPrivateMode((v) => !v)}
                  style={[styles.privateSwitch, privateMode && styles.privateSwitchOn]}>
                  <View style={[styles.privateThumb, privateMode && styles.privateThumbOn]} />
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  disabled={(!message.trim() && !selectedAttachment) || sending}
                  onPress={() => { void sendMessage(); }}
                  style={[styles.sendArrowBtn, ((!message.trim() && !selectedAttachment) || sending) && { opacity: 0.45 }]}>
                  <Text style={styles.sendArrowText}>{uploadingAttachment ? '…' : '➤'}</Text>
                </Pressable>
              </View>
            )}
          </View>
        ) : wide ? (
          <View style={[styles.centerCard, styles.emptyCenter]}>
            <Text style={styles.emptyTitle}>Select a conversation</Text>
            <Text style={styles.emptySmall}>
              Pick an assigned chat or an unassigned WhatsApp inquiry from the left column.
            </Text>
          </View>
        ) : null}

        {/* ══════════════ RIGHT COLUMN: Profile + Conversation History ══════════════ */}
        {showRightPanel && (
          <View style={styles.rightCol}>
            {/* Profile Card */}
            <View style={styles.sideCard}>
              <View style={styles.sideCardHeader}>
                <Text style={styles.sideCardTitle}>Profile</Text>
                {selected?.channel === 'whatsapp' && (
                  <Pressable onPress={() => setTransferOpen(true)}>
                    <GloIcon name="conversations" size={16} color={GloColors.blue} />
                  </Pressable>
                )}
              </View>

              {selected ? (
                <View style={styles.profileBody}>
                  <View style={styles.profileTop}>
                    <View style={[styles.profileAvatar, { backgroundColor: getAvatarColor(selectedName) }]}>
                      <Text style={styles.profileAvatarText}>{getInitials(selectedName)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={styles.profileName}>{selectedName}</Text>
                      <Text style={styles.profileStatusHint}>
                        {selected.channel === 'whatsapp' ? 'Not in your contact list' : 'Team colleague'}
                      </Text>
                    </View>
                  </View>

                  {!!selectedAddress && (
                    <Pressable
                      onPress={() => router.push(`/?tab=Phone&dial=${encodeURIComponent(selectedAddress)}`)}
                      style={styles.profileInfoRow}>
                      <GloIcon name="phoneHandset" size={15} color={GloColors.blue} />
                      <Text style={styles.profilePhone}>{selectedAddress}</Text>
                    </Pressable>
                  )}

                  {selected.channel === 'whatsapp' && (
                    <View style={styles.profileMetaBox}>
                      <Text style={styles.profileMetaLine}>
                        Status: <Text style={styles.profileMetaStrong}>{selected.status || 'waiting'}</Text>
                      </Text>
                      <Text style={styles.profileMetaLine}>
                        Assigned: <Text style={styles.profileMetaStrong}>{selected.assignedAgentName || 'Unassigned'}</Text>
                      </Text>
                      <Text style={styles.profileMetaLine}>
                        Queue: <Text style={styles.profileMetaStrong}>{selected.queueName || 'None'}</Text>
                      </Text>
                    </View>
                  )}
                </View>
              ) : (
                <View style={styles.emptyCenter}>
                  <Text style={styles.emptySmall}>No contact selected</Text>
                </View>
              )}
            </View>

            {/* Conversation History Card */}
            <View style={[styles.sideCard, { flex: 1 }]}>
              <View style={styles.sideCardHeader}>
                <Text style={styles.sideCardTitle}>Conversation History</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <Pressable onPress={() => setShowHistorySearch((v) => !v)}>
                    <GloIcon name="search" size={15} color={GloColors.textSecondary} />
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      if (activeId && token) {
                        void fetchConversationHistory(activeId, token).then(setHistory).catch(() => {});
                      }
                    }}>
                    <GloIcon name="refresh" size={15} color={GloColors.textSecondary} />
                  </Pressable>
                </View>
              </View>

              {showHistorySearch && (
                <View style={styles.historySearchBox}>
                  <TextInput
                    value={historySearch}
                    onChangeText={setHistorySearch}
                    placeholder="Filter history…"
                    style={styles.historySearchInput}
                  />
                </View>
              )}

              <ScrollView style={styles.sideList}>
                {filteredHistory.length === 0 ? (
                  <View style={styles.emptyCenter}>
                    <Text style={styles.emptySmall}>No conversations</Text>
                  </View>
                ) : (
                  filteredHistory.map((h) => (
                    <Pressable
                      key={h.id}
                      onPress={() => { setActiveId(h.id); setSelectedConversationId(h.id); }}
                      style={styles.histItem}>
                      <Text numberOfLines={1} style={styles.histSubject}>{h.subject}</Text>
                      <Text style={styles.histMeta}>
                        Ticket #{h.ticketId || '—'} · {h.status} · {formatRelativeTime(h.lastMessageAt)}
                      </Text>
                    </Pressable>
                  ))
                )}
              </ScrollView>
            </View>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F3F5F8' },
  grid: { flex: 1, padding: 12, gap: 12, backgroundColor: '#F3F5F8' },
  gridWide: { flexDirection: 'row', alignItems: 'stretch' },

  /* ── Side Cards (Left & Right) ── */
  leftCol: { flex: 1, gap: 12 },
  leftColWide: { flex: 0, width: 295 },
  rightCol: { width: 270, gap: 12 },
  sideCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E3E8EE',
    overflow: 'hidden',
    minHeight: 160,
  },
  unassignedCard: { flex: 0.72 },
  sideCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F6',
  },
  sideCardTitle: { color: GloColors.blue, fontSize: 15, fontWeight: '600' },
  sideCardCount: { color: GloColors.blue, fontSize: 11.5, marginTop: 1 },
  newChatBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: GloColors.blue,
    backgroundColor: '#FFFFFF',
  },
  newChatBtnText: { color: GloColors.blue, fontSize: 11, fontWeight: '600' },
  unassignedCountBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: GloColors.amber,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  unassignedCountText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  teamPicker: {
    maxHeight: 140,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F6',
    backgroundColor: '#F9FBFD',
  },
  teamPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#EFF3F6',
  },
  teamPickerName: { flex: 1, color: GloColors.text, fontSize: 12.5, fontWeight: '500' },
  teamPickerStatus: { color: GloColors.textSecondary, fontSize: 11 },
  sideList: { flex: 1 },

  convItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F3F6',
    backgroundColor: '#FFFFFF',
  },
  convItemSelected: { backgroundColor: '#DCEBFF' },
  convAvatarWrap: { position: 'relative' },
  convAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  convAvatarText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '600' },
  waCornerBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: '#25D366',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  waCornerGlyph: { color: '#FFFFFF', fontSize: 9, fontWeight: '900' },
  convBody: { flex: 1, minWidth: 0, gap: 2 },
  convTopLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  convName: { flex: 1, color: GloColors.text, fontSize: 13.5, fontWeight: '500' },
  convNameBold: { fontWeight: '700' },
  convTime: { color: GloColors.blue, fontSize: 10.5 },
  convSubject: { color: GloColors.blue, fontSize: 12 },
  convBottomLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  convPreview: { flex: 1, color: GloColors.textSecondary, fontSize: 11.5 },
  convPreviewBold: { color: GloColors.text, fontWeight: '600' },
  convQueueTag: { color: GloColors.blueDark, fontSize: 10, fontWeight: '600', maxWidth: 85 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#25D366' },
  dot: { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },

  /* ── Center Card ── */
  centerCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E3E8EE',
    overflow: 'hidden',
  },
  threadHeader: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E8EDF2',
    backgroundColor: '#FFFFFF',
    zIndex: 25,
  },
  backBtn: { paddingRight: 6 },
  backText: { color: GloColors.blue, fontSize: 20, fontWeight: '700' },
  subjectBlock: { flex: 1, minWidth: 0, gap: 2 },
  subjectLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  subjectLabel: { color: GloColors.blue, fontSize: 15, fontWeight: '700' },
  subjectText: { color: GloColors.text, fontSize: 15, fontWeight: '500', flexShrink: 1 },
  editPencil: { color: GloColors.blue, fontSize: 14, paddingHorizontal: 4 },
  subjectEditRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  subjectInput: {
    flex: 1,
    height: 30,
    borderWidth: 1,
    borderColor: GloColors.blue,
    borderRadius: 4,
    paddingHorizontal: 8,
    fontSize: 13,
    color: GloColors.text,
  },
  subjectSaveBtn: { backgroundColor: GloColors.blue, paddingHorizontal: 10, height: 30, borderRadius: 4, justifyContent: 'center' },
  subjectSaveText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '600' },
  subjectCancelText: { color: GloColors.textSecondary, fontSize: 15, paddingHorizontal: 4 },
  ticketIdText: { color: GloColors.textSecondary, fontSize: 11.5 },

  statusWrap: { position: 'relative', zIndex: 30 },
  statusPill: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#CBD4DD',
    backgroundColor: '#FFFFFF',
  },
  statusRing: {
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#6F7B85',
  },
  statusPillText: { color: GloColors.text, fontSize: 12.5, fontWeight: '500' },
  statusMenu: {
    position: 'absolute',
    top: 36,
    right: 0,
    minWidth: 155,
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
  statusMenuItem: { paddingHorizontal: 12, paddingVertical: 8 },
  statusMenuText: { color: GloColors.text, fontSize: 12.5 },
  statusMenuDanger: { borderTopWidth: 1, borderTopColor: '#EEF2F5' },
  statusMenuDangerText: { color: GloColors.danger, fontSize: 12.5, fontWeight: '600' },

  transferBtn: {
    height: 32,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: GloColors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  transferBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '600' },

  transferBar: {
    backgroundColor: GloColors.bluePale,
    borderBottomWidth: 1,
    borderBottomColor: GloColors.blueBorder,
    padding: 12,
    gap: 8,
  },
  transferTitle: { color: GloColors.blueDark, fontSize: 12.5, fontWeight: '700' },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chipGroupLabel: { color: GloColors.textSecondary, fontSize: 11.5, fontWeight: '600' },
  pickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 28,
    paddingHorizontal: 11,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: GloColors.border,
    backgroundColor: '#FFFFFF',
  },
  pickChipActive: { borderColor: GloColors.blue, backgroundColor: GloColors.blueSoft },
  pickChipText: { color: GloColors.text, fontSize: 11.5 },
  transferActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  transferCancelBtn: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: GloColors.border,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
  },
  transferCancelText: { color: GloColors.textSecondary, fontSize: 12, fontWeight: '600' },
  transferConfirmBtn: {
    height: 30,
    paddingHorizontal: 14,
    borderRadius: 4,
    backgroundColor: GloColors.blue,
    justifyContent: 'center',
  },
  transferConfirmText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },

  toastBanner: {
    backgroundColor: '#E6F4EA',
    color: '#155724',
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 6,
  },

  /* ── Messages Timeline ── */
  messageList: { flexGrow: 1, justifyContent: 'flex-end', padding: 18, gap: 10 },
  dayDivider: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 10 },
  dayLine: { flex: 1, height: 1, backgroundColor: '#E5EAF0' },
  dayText: { color: GloColors.textSecondary, fontSize: 11.5, fontWeight: '500' },
  systemEvent: {
    textAlign: 'center',
    color: '#8894A0',
    fontSize: 12,
    paddingVertical: 4,
  },
  msgRow: { flexDirection: 'row', justifyContent: 'flex-start' },
  msgRowOwn: { justifyContent: 'flex-end' },
  msgCol: { maxWidth: '78%', gap: 3 },
  msgSenderLabel: { color: GloColors.textSecondary, fontSize: 11, fontWeight: '600', paddingHorizontal: 4 },
  msgWithAvatar: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  msgWithAvatarOwn: { flexDirection: 'row' },
  miniAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#E4E7EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubble: { borderRadius: 10, paddingHorizontal: 13, paddingVertical: 9, minWidth: 90 },
  ownBubble: { backgroundColor: '#5A6778' },
  privateBubble: { backgroundColor: '#5A6778', borderWidth: 1, borderColor: '#455160' },
  otherBubble: { backgroundColor: '#F1F4F8', borderWidth: 1, borderColor: '#E3E8EE' },
  deletedBubble: { backgroundColor: '#EAECEF' },
  deletedText: { color: '#64748B', fontSize: 12.5, fontStyle: 'italic' },
  msgText: { color: GloColors.text, fontSize: 13.5, lineHeight: 19 },
  msgTextLight: { color: '#FFFFFF' },
  bubbleMeta: { flexDirection: 'row', justifyContent: 'flex-end', gap: 6, marginTop: 4 },
  metaTime: { color: GloColors.textSecondary, fontSize: 10 },
  metaTimeLight: { color: '#D7E0EA' },
  msgActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, paddingRight: 40 },
  msgActionLink: { color: GloColors.textSecondary, fontSize: 10.5, fontWeight: '600' },

  imageAttachment: { width: 220, height: 165, borderRadius: 6, marginBottom: 6, backgroundColor: '#E5E9EC' },
  fileCard: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, borderRadius: 6, marginBottom: 6, maxWidth: 240 },
  ownFileCard: { backgroundColor: 'rgba(255,255,255,0.16)' },
  otherFileCard: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DCE3E8' },
  fileName: { color: GloColors.text, fontSize: 12, fontWeight: '600' },
  fileMeta: { color: GloColors.textSecondary, fontSize: 10 },

  voicePlayerCard: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, borderRadius: 8, minWidth: 200, marginBottom: 4 },
  ownVoiceCard: { backgroundColor: 'rgba(255,255,255,0.14)' },
  otherVoiceCard: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DCE3E8' },
  playBtn: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  ownPlayBtn: { backgroundColor: '#FFFFFF' },
  otherPlayBtn: { backgroundColor: GloColors.blue },
  playBtnText: { fontSize: 13, fontWeight: '700' },
  ownPlayBtnText: { color: '#5A6778' },
  otherPlayBtnText: { color: '#FFFFFF' },
  voiceProgressCol: { flex: 1, gap: 4 },
  waveformContainer: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 20 },
  waveformBar: { flex: 1, borderRadius: 2 },
  ownWaveFilled: { backgroundColor: '#FFFFFF' },
  ownWaveEmpty: { backgroundColor: 'rgba(255,255,255,0.35)' },
  otherWaveFilled: { backgroundColor: GloColors.blue },
  otherWaveEmpty: { backgroundColor: '#CBD5DC' },
  voiceTimeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  voiceTimeText: { fontSize: 9.5, color: GloColors.textSecondary },
  voiceLabel: { fontSize: 9.5, color: GloColors.textSecondary },
  ownVoiceTime: { color: '#E2EBF5' },

  claimBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: '#FFF8E8',
    borderTopWidth: 1,
    borderTopColor: '#F3DFB0',
    flexWrap: 'wrap',
  },
  claimBannerText: { flex: 1, color: '#7A5910', fontSize: 12, fontWeight: '600' },
  claimBtn: { backgroundColor: GloColors.blue, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14 },
  claimBtnText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '600' },
  claimOutlineBtn: { borderWidth: 1, borderColor: GloColors.blue, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14, backgroundColor: '#FFFFFF' },
  claimOutlineBtnText: { color: GloColors.blue, fontSize: 11.5, fontWeight: '600' },

  attachmentBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 7,
    backgroundColor: GloColors.bluePale,
    borderTopWidth: 1,
    borderTopColor: GloColors.blueBorder,
  },
  attachmentName: { color: GloColors.text, fontSize: 12, flex: 1 },
  editingBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 6,
    backgroundColor: '#FEF3C7',
    borderTopWidth: 1,
    borderTopColor: '#FDE68A',
  },
  editingText: { color: '#92400E', fontSize: 12, fontWeight: '600' },
  editingCancel: { color: '#92400E', fontSize: 12, fontWeight: '700' },
  emojiBox: { maxHeight: 140, borderTopWidth: 1, borderTopColor: '#E8EDF2', padding: 8, backgroundColor: '#FFFFFF' },
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  emojiBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  composerError: { color: GloColors.danger, fontSize: 12, paddingHorizontal: 14, paddingTop: 6 },

  /* ── Composer Bar ── */
  composerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#E8EDF2',
    backgroundColor: '#FFFFFF',
  },
  composerBox: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D5DCE3',
    backgroundColor: '#F7F9FB',
    paddingHorizontal: 12,
  },
  composerBoxPrivate: {
    backgroundColor: '#5A6778',
    borderColor: '#4B5766',
  },
  composerInput: { flex: 1, minHeight: 38, color: GloColors.text, fontSize: 13.5 },
  iconBtn: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  privateSwitch: {
    width: 42,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#CFD8E2',
    padding: 2,
    justifyContent: 'center',
  },
  privateSwitchOn: { backgroundColor: GloColors.blue },
  privateThumb: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    alignSelf: 'flex-start',
  },
  privateThumbOn: { alignSelf: 'flex-end' },
  sendArrowBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  sendArrowText: { color: '#5A6778', fontSize: 20, fontWeight: '700' },

  recordingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    backgroundColor: '#FEF2F2',
    borderTopWidth: 1,
    borderTopColor: '#FECACA',
  },
  redDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#DC2626' },
  recordingText: { flex: 1, color: '#991B1B', fontSize: 12.5, fontWeight: '700' },
  cancelRecBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 4, backgroundColor: '#FEE2E2' },
  cancelRecText: { color: '#B91C1C', fontSize: 12, fontWeight: '600' },
  sendRecBtn: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 4, backgroundColor: '#25D366' },
  sendRecText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },

  /* ── Right Column Profile & History ── */
  profileBody: { padding: 14, gap: 14 },
  profileTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  profileAvatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  profileAvatarText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  profileName: { color: GloColors.text, fontSize: 15, fontWeight: '600' },
  profileStatusHint: { color: '#E07A22', fontSize: 11.5, marginTop: 1 },
  profileInfoRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  profilePhone: { color: GloColors.text, fontSize: 13.5 },
  profileMetaBox: { backgroundColor: '#F7F9FB', borderRadius: 6, padding: 10, gap: 5, borderWidth: 1, borderColor: '#E8EDF2' },
  profileMetaLine: { color: GloColors.textSecondary, fontSize: 12 },
  profileMetaStrong: { color: GloColors.text, fontWeight: '600', textTransform: 'capitalize' },

  historySearchBox: { padding: 8, borderBottomWidth: 1, borderBottomColor: '#EEF2F6' },
  historySearchInput: { height: 30, borderWidth: 1, borderColor: '#D8DFE6', borderRadius: 4, paddingHorizontal: 8, fontSize: 12 },
  histItem: { paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F0F3F6', gap: 3 },
  histSubject: { color: GloColors.text, fontSize: 12.5, fontWeight: '600' },
  histMeta: { color: GloColors.textSecondary, fontSize: 10.5 },

  emptyCenter: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 6 },
  emptyTitle: { color: GloColors.text, fontSize: 16, fontWeight: '600' },
  emptySmall: { color: GloColors.textSecondary, fontSize: 12.5, textAlign: 'center', padding: 14 },
});
