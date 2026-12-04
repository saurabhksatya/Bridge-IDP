"use client";

import { env } from "@/env";
import { authClient } from "@/server/better-auth/client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

export type SignalColor = "green" | "yellow" | "red";
export type SignalMode = "auto" | SignalColor;

export interface BridgeSignal {
  online: boolean;
  signal: {
    color: SignalColor;
    automatic: SignalColor;
    mode: SignalMode;
  } | null;
  pending: SignalMode | null;
  error?: string;
}

interface WebSocketContextType {
  isConnected: boolean;
  lastMessage: MessageEvent | null;
  signals: Record<string, BridgeSignal>;
  requestSignal: (bridgeId: string, mode: SignalMode) => boolean;
}

const WebSocketContext = createContext<WebSocketContextType | undefined>(
  undefined,
);

export function useWebSocket() {
  const context = useContext(WebSocketContext);
  if (!context)
    throw new Error("useWebSocket must be used within a WebSocketProvider");
  return context;
}

export function WebSocketProvider({ children }: { children: React.ReactNode }) {
  const [isConnected, setIsConnected] = useState(false);
  const [lastMessage, setLastMessage] = useState<MessageEvent | null>(null);
  const [signals, setSignals] = useState<Record<string, BridgeSignal>>({});
  const socket = useRef<WebSocket | null>(null);
  const { data: session } = authClient.useSession();
  const userId = session?.user?.id;
  const secret = (session?.user as { secret?: string } | undefined)?.secret;

  useEffect(() => {
    if (!userId || !secret) return;
    let stopped = false;
    let attempts = 0;
    let retry: ReturnType<typeof setTimeout>;
    let connectTimeout: ReturnType<typeof setTimeout>;
    let idleTimeout: ReturnType<typeof setTimeout>;
    const url = `${env.NEXT_PUBLIC_WEBSOCKET_URL.replace(/\/$/, "")}/${encodeURIComponent(userId)}/${encodeURIComponent(secret)}`;

    function scheduleReconnect() {
      if (stopped) return;
      retry = setTimeout(connect, Math.min(500 * 2 ** attempts, 5000));
      attempts = Math.min(attempts + 1, 4);
    }

    function connect() {
      if (stopped) return;
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        scheduleReconnect();
        return;
      }
      socket.current = ws;
      function retireSocket() {
        if (stopped || socket.current !== ws) return;
        clearTimeout(connectTimeout);
        clearTimeout(idleTimeout);
        socket.current = null;
        setIsConnected(false);
        setSignals({});
        ws.close();
        scheduleReconnect();
      }

      connectTimeout = setTimeout(retireSocket, 6000);
      function expectActivity() {
        clearTimeout(idleTimeout);
        idleTimeout = setTimeout(retireSocket, 12_000);
      }

      ws.onopen = () => {
        if (stopped || socket.current !== ws) return;
        clearTimeout(connectTimeout);
        attempts = 0;
        expectActivity();
        setIsConnected(true);
      };
      ws.onmessage = (event: MessageEvent<string>) => {
        if (stopped || socket.current !== ws) return;
        expectActivity();
        try {
          const message = JSON.parse(event.data) as
            | ({ type: "signal_state"; bridgeId: string } & BridgeSignal)
            | { type: "signal_error"; bridgeId: string; reason: string }
            | { type: "heartbeat" }
            | { type?: undefined };
          if (message.type === "signal_state") {
            setSignals((current) => ({
              ...current,
              [message.bridgeId]: message,
            }));
          } else if (message.type === "signal_error") {
            setSignals((current) => {
              const device = current[message.bridgeId];
              return {
                ...current,
                [message.bridgeId]: {
                  ...(device ?? { online: false, signal: null, pending: null }),
                  error: message.reason,
                },
              };
            });
          } else if (message.type !== "heartbeat") {
            setLastMessage(event);
          }
        } catch {
          // Ignore malformed frames while keeping the connection open.
        }
      };
      ws.onerror = retireSocket;
      ws.onclose = retireSocket;
    }

    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(connectTimeout);
      clearTimeout(idleTimeout);
      socket.current?.close();
      socket.current = null;
      setIsConnected(false);
      setSignals({});
      setLastMessage(null);
    };
  }, [userId, secret]);

  const requestSignal = useCallback((bridgeId: string, mode: SignalMode) => {
    const ws = socket.current;
    if (ws?.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify({ type: "signal_override", bridgeId, mode }));
      return true;
    } catch {
      return false;
    }
  }, []);

  return (
    <WebSocketContext.Provider
      value={{ isConnected, lastMessage, signals, requestSignal }}
    >
      {children}
    </WebSocketContext.Provider>
  );
}
