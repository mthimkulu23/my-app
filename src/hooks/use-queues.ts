import { useCallback, useEffect, useState } from 'react';

import {
  apiRequest,
  createQueue as apiCreateQueue,
  deleteQueue as apiDeleteQueue,
  toggleQueueMembership as apiToggleQueue,
  type QueueEntry,
  type QueueStrategy,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';

export function useQueues() {
  const { token } = useAuth();
  const [queues, setQueues] = useState<QueueEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!token) {
      setQueues([]);
      setLoading(false);
      return;
    }
    try {
      const result = await apiRequest<QueueEntry[]>('/api/queues', {}, token);
      setQueues(result);
      setError('');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to load queues.');
    } finally {
      setLoading(false);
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

  const createQueue = useCallback(
    async (input: { name: string; description?: string; strategy?: QueueStrategy }) => {
      if (!token) throw new Error('Sign in before creating a queue.');
      const created = await apiCreateQueue(input, token);
      setQueues((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name)));
      return created;
    },
    [token]
  );

  const toggleQueue = useCallback(
    async (queueId: string) => {
      if (!token) throw new Error('Sign in before updating queue membership.');
      const updated = await apiToggleQueue(queueId, token);
      setQueues((current) => current.map((q) => (q.id === updated.id ? updated : q)));
      return updated;
    },
    [token]
  );

  const removeQueue = useCallback(
    async (queueId: string) => {
      if (!token) throw new Error('Sign in before deleting a queue.');
      await apiDeleteQueue(queueId, token);
      setQueues((current) => current.filter((q) => q.id !== queueId));
    },
    [token]
  );

  return {
    queues,
    loading,
    error,
    refresh,
    createQueue,
    toggleQueue,
    removeQueue,
  };
}
