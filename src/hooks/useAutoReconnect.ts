import { useCallback, useEffect, useRef, useState } from 'react';
import { isStandaloneHtmlRuntime } from '../utils/standaloneMode.ts';

export interface AutoReconnectOptions {
  /** Whether app has pending offline/sync work that justifies lightweight periodic checks. */
  hasPendingReconnect?: boolean;
  /** Optional server probe URL (skipped in standalone HTML runtime). */
  probeUrl?: string;
  /** Periodic connectivity check interval in ms while offline or pending reconnect. */
  pollIntervalMs?: number;
  /** Invoked automatically when transitioning from offline -> online (or recovering from offline startup). */
  onReconnect: () => Promise<void> | void;
}

export interface AutoReconnectState {
  isOnline: boolean;
  startedOffline: boolean;
  reconnecting: boolean;
  showReconnected: boolean;
}

export function useAutoReconnect({
  hasPendingReconnect = false,
  probeUrl = '/api/auth/status',
  pollIntervalMs = 20000,
  onReconnect,
}: AutoReconnectOptions): AutoReconnectState {
  const initialOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const [isOnline, setIsOnline] = useState<boolean>(initialOnline);
  const [startedOffline] = useState<boolean>(!initialOnline);
  const [reconnecting, setReconnecting] = useState<boolean>(false);
  const [showReconnected, setShowReconnected] = useState<boolean>(false);

  const wasOfflineRef = useRef<boolean>(!initialOnline);
  const reconnectingRef = useRef<boolean>(false);
  const reconnectedTimerRef = useRef<number | null>(null);
  const onReconnectRef = useRef(onReconnect);
  onReconnectRef.current = onReconnect;

  const triggerReconnect = useCallback(async (showBanner: boolean) => {
    if (reconnectingRef.current) return;
    reconnectingRef.current = true;
    setReconnecting(true);
    try {
      await onReconnectRef.current();
    } catch {
      // Non-blocking reconnect attempt
    } finally {
      reconnectingRef.current = false;
      setReconnecting(false);
    }

    if (showBanner && typeof window !== 'undefined') {
      setShowReconnected(true);
      if (reconnectedTimerRef.current !== null) {
        window.clearTimeout(reconnectedTimerRef.current);
      }
      reconnectedTimerRef.current = window.setTimeout(() => {
        reconnectedTimerRef.current = null;
        setShowReconnected(false);
      }, 3000);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOnline = () => {
      const recovering = wasOfflineRef.current;
      wasOfflineRef.current = false;
      setIsOnline(true);
      void triggerReconnect(recovering);
    };

    const handleOffline = () => {
      wasOfflineRef.current = true;
      setIsOnline(false);
      setShowReconnected(false);
      if (reconnectedTimerRef.current !== null) {
        window.clearTimeout(reconnectedTimerRef.current);
        reconnectedTimerRef.current = null;
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectedTimerRef.current !== null) {
        window.clearTimeout(reconnectedTimerRef.current);
      }
    };
  }, [triggerReconnect]);

  // Lightweight periodic connectivity check when offline or when a reconnect/sync is pending
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const shouldPoll = !isOnline || hasPendingReconnect;
    if (!shouldPoll) return;

    const checkConnectivity = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        // In standalone HTML runtime, browser navigator.onLine is authoritative
        if (isStandaloneHtmlRuntime()) {
          if (wasOfflineRef.current) {
            wasOfflineRef.current = false;
            setIsOnline(true);
            await triggerReconnect(true);
          } else if (hasPendingReconnect) {
            await triggerReconnect(false);
          }
          return;
        }

        // Lightweight network probe with short timeout
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeoutId = controller ? window.setTimeout(() => controller.abort(), 3000) : null;
        try {
          const res = await fetch(probeUrl, {
            method: 'GET',
            cache: 'no-store',
            credentials: 'same-origin',
            signal: controller?.signal,
          });
          if (res.ok || res.status < 500) {
            const recovering = wasOfflineRef.current;
            wasOfflineRef.current = false;
            setIsOnline(true);
            await triggerReconnect(recovering);
          }
        } catch {
          // Still unreachable — remain quiet and retry on next tick or 'online' event
        } finally {
          if (timeoutId !== null) window.clearTimeout(timeoutId);
        }
      }
    };

    const intervalId = window.setInterval(() => {
      void checkConnectivity();
    }, pollIntervalMs);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isOnline, hasPendingReconnect, probeUrl, pollIntervalMs, triggerReconnect]);

  return {
    isOnline,
    startedOffline,
    reconnecting,
    showReconnected,
  };
}
