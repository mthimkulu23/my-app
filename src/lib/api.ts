import { Platform } from 'react-native';

export type AppUser = {
  id: string;
  displayName: string;
  email: string;
  role: 'customer' | 'agent' | 'supervisor';
  agentId?: string | null;
};

export type AgentDirectoryEntry = {
  id: string;
  displayName: string;
  role?: 'agent' | 'supervisor';
  agentId?: string | null;
  online: boolean;
  lastSeenAt: string | null;
};

export type AgentShiftEntry = {
  id: string;
  agentId: string;
  agentName: string;
  email: string;
  loginAt: string;
  logoutAt: string | null;
  durationMinutes: number;
  status: 'active' | 'completed';
};

export type QueueStrategy = 'Ring All' | 'Round Robin' | 'Least Recent' | 'Callback';

export type QueueEntry = {
  id: string;
  name: string;
  description: string;
  strategy: QueueStrategy;
  loggedInCount: number;
  waitingCount: number;
  joined: boolean;
  agentIds: string[];
  createdAt: string;
};

export type SupervisorAgentRow = {
  id: string;
  agentId?: string | null;
  displayName: string;
  email: string;
  role: 'agent' | 'supervisor';
  online: boolean;
  lastSeenAt: string | null;
  joinedQueues: string[];
  callsToday: number;
  activeCallCount: number;
  activeShiftLoginAt: string | null;
  activeShiftMinutes: number;
};

export type SupervisorCallRow = {
  id: string;
  callSid: string;
  ownerId: string;
  ownerName: string;
  from: string;
  to: string;
  direction: 'inbound' | 'outbound';
  mode: 'live' | 'demo';
  status: string;
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  durationSeconds: number;
  transferredTo: string | null;
  transferredBy: string | null;
};

export type SupervisorConversationRow = {
  id: string;
  channel: 'internal' | 'whatsapp';
  contactName: string | null;
  contactAddress: string | null;
  participants: ConversationParticipant[];
  queueName: string;
  status: 'waiting' | 'assigned' | 'closed';
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  lastMessageText: string;
  lastMessageAt: string | null;
  lastSenderName: string;
};

export type SupervisorOverview = {
  summary: {
    agentsOnline: number;
    totalAgents: number;
    activeCalls: number;
    callsToday: number;
    queuesCount: number;
    openConversations: number;
    waitingConversations: number;
    activeShifts: number;
  };
  agents: SupervisorAgentRow[];
  activeCalls: SupervisorCallRow[];
  recentCalls: SupervisorCallRow[];
  shifts: AgentShiftEntry[];
  conversations: SupervisorConversationRow[];
  queues: QueueEntry[];
};

export type DashboardAgentRow = {
  id: string;
  displayName: string;
  agentId: string | null;
  role: 'agent' | 'supervisor';
  online: boolean;
  stateMinutes: number;
  callsCount: number;
  liveChatCount: number;
  liveChatLimit: number;
  messagingCount: number;
  messagingLimit: number;
  emailCount: number;
  emailLimit: number;
  activeUnits: number;
  totalCapacity: number;
  workloadPct: number;
};

export type DashboardOverview = {
  agents: DashboardAgentRow[];
  queues: QueueEntry[];
  myPerformance: {
    workloadPct: number;
    capacityByChannel: {
      calls: number;
      liveChat: number;
      messaging: number;
      email: number;
    };
    carriedOver: number;
    todayConversations: number;
    closedToday: number;
    avgSpeedSeconds: number;
    avgHandleSeconds: number;
    byQueue: { label: string; count: number }[];
    byChannel: { label: string; count: number }[];
    assignedQueues: string[];
    assignedChannels: string[];
  };
};

export type AgentNoteItem = {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  visibility: 'personal' | 'team';
  createdAt: string;
};

export type BannedCustomerItem = {
  id: string;
  name: string;
  email: string;
  customerId: string;
  ipAddress: string;
  startDate: string;
  endDate: string | null;
  reason: string;
  bannedByName: string;
};

export type CannedResponseItem = {
  id: string;
  shortcut: string;
  title: string;
  body: string;
  createdByName: string;
};

export type WhatsAppTemplateItem = {
  id: string;
  name: string;
  category: 'Utility' | 'Support' | 'Marketing';
  language: string;
  body: string;
};

export type UserSettingsPrefs = {
  desktopNotifications: boolean;
  soundAlerts: boolean;
  autoAnswer: boolean;
  ringtone: string;
  voiceAlertOnQueueWait: boolean;
  emailSignature: string;
};

export type ConversationParticipant = {
  id?: string;
  _id?: string;
  displayName: string;
};

export type ConversationSummary = {
  id: string;
  participants: ConversationParticipant[];
  channel: 'internal' | 'whatsapp';
  contactName?: string | null;
  contactAddress?: string | null;
  ticketId?: number | null;
  subject?: string;
  queueName?: string;
  status?: 'waiting' | 'assigned' | 'closed';
  assignedAgentId?: string | null;
  assignedAgentName?: string | null;
  lastMessageText: string;
  lastMessageAt: string | null;
  lastSenderId?: string | null;
  lastSenderName?: string | null;
  unread?: boolean;
  unreadCount?: number;
};

export type ConversationHistoryItem = {
  id: string;
  ticketId: number | null;
  subject: string;
  status: 'waiting' | 'assigned' | 'closed';
  lastMessageAt: string;
};

export type MessageAttachment = {
  url: string;
  fileName: string;
  fileType: string;
  fileSize?: number;
};

export type ChatMessage = {
  id: string;
  senderId: string | null;
  senderName: string;
  direction: 'internal' | 'inbound' | 'outbound' | 'system';
  isPrivate?: boolean;
  text: string;
  attachment?: MessageAttachment | null;
  isDeleted?: boolean;
  isEdited?: boolean;
  editedAt?: string | null;
  createdAt: string;
};

export type CallLogEntry = {
  id: string;
  from: string;
  to: string;
  direction: 'inbound' | 'outbound';
  mode: 'live' | 'demo';
  status: 'initiated' | 'ringing' | 'in-progress' | 'completed' | 'busy' | 'failed' | 'no-answer' | 'canceled';
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  durationSeconds: number;
};

export type AnalyticsDayBucket = { label: string; count: number };
export type AnalyticsTopNumber = { number: string; count: number };
export type AnalyticsReport = {
  calls: {
    today: number;
    thisWeek: number;
    last30Days: number;
    avgDurationSeconds: number;
    busiestHour: string | null;
    byDay: AnalyticsDayBucket[];
    topNumbers: AnalyticsTopNumber[];
  };
  inquiries: {
    whatsappToday: number;
    whatsappThisWeek: number;
    whatsappLast30: number;
    internalChatsLast30: number;
    openInquiries: number;
  };
};

export function getBaseApiUrl(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      const port = process.env.EXPO_PUBLIC_API_URL?.match(/:(\d+)/)?.[1] || '4000';
      return `http://${host}:${port}`;
    }
  }
  return process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '') || '';
}

export async function apiRequest<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const apiUrl = getBaseApiUrl();
  if (!apiUrl) throw new Error('Set EXPO_PUBLIC_API_URL in the app .env file to connect to the API.');

  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new Error('Could not reach the API. Check the server and EXPO_PUBLIC_API_URL.');
  }

  const body = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
  return body as T;
}

export function getAssetUrl(path: string): string {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const base = getBaseApiUrl();
  return `${base}${path.startsWith('/') ? '' : '/'}${path}`;
}

export async function uploadAttachment(file: { fileName: string; fileType: string; data: string }, token: string): Promise<MessageAttachment> {
  return apiRequest<MessageAttachment>('/api/upload', {
    method: 'POST',
    body: JSON.stringify(file),
  }, token);
}

export async function markConversationRead(conversationId: string, token: string): Promise<void> {
  await apiRequest<void>(`/api/conversations/${conversationId}/read`, {
    method: 'POST',
  }, token);
}

export async function editChatMessage(conversationId: string, messageId: string, text: string, token: string): Promise<ChatMessage> {
  return apiRequest<ChatMessage>(`/api/conversations/${conversationId}/messages/${messageId}`, {
    method: 'PATCH',
    body: JSON.stringify({ text }),
  }, token);
}

export async function deleteChatMessage(conversationId: string, messageId: string, token: string): Promise<{ id: string; isDeleted: boolean }> {
  return apiRequest<{ id: string; isDeleted: boolean }>(`/api/conversations/${conversationId}/messages/${messageId}`, {
    method: 'DELETE',
  }, token);
}

export async function deleteConversationThread(conversationId: string, token: string): Promise<{ success: boolean; id: string }> {
  return apiRequest<{ success: boolean; id: string }>(`/api/conversations/${conversationId}`, {
    method: 'DELETE',
  }, token);
}

export async function updateConversationMeta(
  conversationId: string,
  payload: { subject?: string; status?: 'waiting' | 'assigned' | 'closed' },
  token: string
): Promise<{ id: string; subject: string; status: 'waiting' | 'assigned' | 'closed'; assignedAgentId: string | null }> {
  return apiRequest(`/api/conversations/${conversationId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }, token);
}

export async function assignConversation(
  conversationId: string,
  payload: { targetAgentId?: string | null; queueName?: string },
  token: string
): Promise<{
  id: string;
  queueName: string;
  status: 'waiting' | 'assigned' | 'closed';
  assignedAgentId: string | null;
  assignedAgentName: string | null;
}> {
  return apiRequest(`/api/conversations/${conversationId}/assign`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }, token);
}

export async function fetchConversationHistory(
  conversationId: string,
  token: string
): Promise<ConversationHistoryItem[]> {
  return apiRequest<ConversationHistoryItem[]>(`/api/conversations/${conversationId}/history`, {}, token);
}

export async function createQueue(
  input: { name: string; description?: string; strategy?: QueueStrategy },
  token: string
): Promise<QueueEntry> {
  return apiRequest<QueueEntry>('/api/queues', {
    method: 'POST',
    body: JSON.stringify(input),
  }, token);
}

export async function toggleQueueMembership(queueId: string, token: string): Promise<QueueEntry> {
  return apiRequest<QueueEntry>(`/api/queues/${queueId}/toggle`, {
    method: 'POST',
  }, token);
}

export async function deleteQueue(queueId: string, token: string): Promise<{ success: boolean; id: string }> {
  return apiRequest<{ success: boolean; id: string }>(`/api/queues/${queueId}`, {
    method: 'DELETE',
  }, token);
}

export async function fetchSupervisorOverview(token: string): Promise<SupervisorOverview> {
  return apiRequest<SupervisorOverview>('/api/supervisor/overview', {}, token);
}

export async function supervisorRedirectCall(
  callId: string,
  payload: { targetAgentId?: string; destination?: string },
  token: string
): Promise<{ success: boolean; id: string; transferredTo: string; transferredBy: string; status: string }> {
  return apiRequest(`/api/supervisor/calls/${callId}/redirect`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }, token);
}

export async function supervisorEndCall(
  callId: string,
  token: string
): Promise<{ success: boolean; id: string; status: string }> {
  return apiRequest(`/api/supervisor/calls/${callId}/end`, {
    method: 'POST',
  }, token);
}

export async function supervisorAssignConversation(
  conversationId: string,
  payload: { assignedAgentId?: string | null; queueName?: string; status?: 'waiting' | 'assigned' | 'closed' },
  token: string
): Promise<{
  id: string;
  queueName: string;
  status: 'waiting' | 'assigned' | 'closed';
  assignedAgentId: string | null;
  assignedAgentName: string | null;
}> {
  return apiRequest(`/api/supervisor/conversations/${conversationId}/assign`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }, token);
}

export async function supervisorSetUserRole(
  userId: string,
  role: 'agent' | 'supervisor',
  token: string
): Promise<{ id: string; displayName: string; email: string; role: 'agent' | 'supervisor' }> {
  return apiRequest(`/api/supervisor/users/${userId}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  }, token);
}

export async function fetchDashboardOverview(token: string): Promise<DashboardOverview> {
  return apiRequest<DashboardOverview>('/api/dashboard', {}, token);
}

export async function fetchAgentNotes(token: string): Promise<AgentNoteItem[]> {
  return apiRequest<AgentNoteItem[]>('/api/notes', {}, token);
}

export async function createAgentNote(
  payload: { text: string; visibility: 'personal' | 'team' },
  token: string
): Promise<AgentNoteItem> {
  return apiRequest<AgentNoteItem>('/api/notes', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, token);
}

export async function deleteAgentNote(noteId: string, token: string): Promise<{ success: boolean; id: string }> {
  return apiRequest<{ success: boolean; id: string }>(`/api/notes/${noteId}`, {
    method: 'DELETE',
  }, token);
}

export async function fetchBannedCustomers(token: string): Promise<BannedCustomerItem[]> {
  return apiRequest<BannedCustomerItem[]>('/api/settings/banned-customers', {}, token);
}

export async function createBannedCustomer(
  payload: { name: string; email?: string; customerId?: string; ipAddress?: string; reason?: string },
  token: string
): Promise<BannedCustomerItem> {
  return apiRequest<BannedCustomerItem>('/api/settings/banned-customers', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, token);
}

export async function deleteBannedCustomer(id: string, token: string): Promise<{ success: boolean; id: string }> {
  return apiRequest(`/api/settings/banned-customers/${id}`, { method: 'DELETE' }, token);
}

export async function fetchCannedResponses(token: string): Promise<CannedResponseItem[]> {
  return apiRequest<CannedResponseItem[]>('/api/settings/canned-responses', {}, token);
}

export async function createCannedResponse(
  payload: { shortcut: string; title: string; body: string },
  token: string
): Promise<CannedResponseItem> {
  return apiRequest<CannedResponseItem>('/api/settings/canned-responses', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, token);
}

export async function deleteCannedResponse(id: string, token: string): Promise<{ success: boolean; id: string }> {
  return apiRequest(`/api/settings/canned-responses/${id}`, { method: 'DELETE' }, token);
}

export async function fetchWhatsAppTemplates(token: string): Promise<WhatsAppTemplateItem[]> {
  return apiRequest<WhatsAppTemplateItem[]>('/api/settings/whatsapp-templates', {}, token);
}

export async function createWhatsAppTemplate(
  payload: { name: string; category: 'Utility' | 'Support' | 'Marketing'; language?: string; body: string },
  token: string
): Promise<WhatsAppTemplateItem> {
  return apiRequest<WhatsAppTemplateItem>('/api/settings/whatsapp-templates', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, token);
}

export async function deleteWhatsAppTemplate(id: string, token: string): Promise<{ success: boolean; id: string }> {
  return apiRequest(`/api/settings/whatsapp-templates/${id}`, { method: 'DELETE' }, token);
}

export async function fetchUserPreferences(token: string): Promise<UserSettingsPrefs> {
  return apiRequest<UserSettingsPrefs>('/api/settings/preferences', {}, token);
}

export async function updateUserPreferences(
  payload: Partial<UserSettingsPrefs>,
  token: string
): Promise<UserSettingsPrefs> {
  return apiRequest<UserSettingsPrefs>('/api/settings/preferences', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }, token);
}