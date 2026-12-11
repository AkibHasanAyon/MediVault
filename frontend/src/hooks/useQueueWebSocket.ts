import { useState, useEffect, useRef, useCallback } from 'react';

export interface QueueWebSocketEvent {
  event: string;
  clinic_id: string;
  doctor_id?: string | null;
  timestamp: string;
  data: unknown;
}

const MIN_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;

/**
 * Live queue updates over /ws/queue/<clinic>/[doctor/<doctor>/].
 *
 * One socket per (clinicId, doctorId). The callback is kept in a ref, so passing an inline
 * function does not tear the socket down on every render. Dropped connections retry with
 * exponential backoff (1 s → 30 s); nothing reconnects after unmount or when the ids change.
 */
export function useQueueWebSocket(
  clinicId?: string,
  doctorId?: string,
  onEvent?: (event: QueueWebSocketEvent) => void
) {
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [lastEvent, setLastEvent] = useState<QueueWebSocketEvent | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const onEventRef = useRef(onEvent);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (!clinicId) {
      setIsConnected(false);
      return;
    }

    let disposed = false;
    let retryMs = MIN_RETRY_MS;
    let retryTimer: number | null = null;

    const connect = () => {
      if (disposed) return;
      const token = localStorage.getItem('access_token');
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      let url = `${protocol}//${window.location.host}/ws/queue/${encodeURIComponent(clinicId)}/`;
      if (doctorId) url += `doctor/${encodeURIComponent(doctorId)}/`;
      if (token) url += `?token=${encodeURIComponent(token)}`;

      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch {
        scheduleRetry();
        return;
      }
      socketRef.current = socket;

      socket.onopen = () => {
        if (disposed || socketRef.current !== socket) return;
        retryMs = MIN_RETRY_MS;
        setIsConnected(true);
      };

      socket.onmessage = (message) => {
        try {
          const payload = JSON.parse(message.data);
          if (payload.event) {
            setLastEvent(payload);
            onEventRef.current?.(payload);
          }
        } catch {
          // Non-JSON frame (e.g. ping) — ignore.
        }
      };

      socket.onclose = () => {
        if (socketRef.current !== socket) return; // an older socket closing late
        socketRef.current = null;
        setIsConnected(false);
        scheduleRetry();
      };

      socket.onerror = () => {
        socket.close();
      };
    };

    const scheduleRetry = () => {
      if (disposed || retryTimer !== null) return;
      const delay = retryMs;
      retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        connect();
      }, delay);
    };

    connect();

    return () => {
      disposed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      const socket = socketRef.current;
      socketRef.current = null;
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
      setIsConnected(false);
    };
  }, [clinicId, doctorId]);

  const sendAction = useCallback((action: string, payload: Record<string, unknown> = {}) => {
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ action, ...payload }));
    }
  }, []);

  return { isConnected, lastEvent, sendAction };
}
