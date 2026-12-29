import { Platform } from 'react-native';

export type AppUser = {
  id: string;
  displayName: string;
  email: string;
  role: 'customer' | 'agent';
};

export type AgentDirectoryEntry = {
  id: string;
  displayName: string;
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
  lastMessageText: string;
  lastMessageAt: string | null;
  lastSenderId?: string | null;
  lastSenderName?: string | null;
  unread?: boolean;
  unreadCount?: number;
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
  direction: 'internal' | 'inbound' | 'outbound';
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
  } catch (err) {
    console.error(`[API Error] Could not connect to ${apiUrl}${path}:`, err);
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