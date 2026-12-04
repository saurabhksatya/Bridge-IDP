"use client";

import { useState } from "react";
import { TrafficCone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  useWebSocket,
  type SignalColor,
  type SignalMode,
} from "@/contexts/websocket-context";

const colors = [
  { value: "red", label: "Red", active: "bg-red-500" },
  { value: "yellow", label: "Yellow", active: "bg-yellow-400" },
  { value: "green", label: "Green", active: "bg-emerald-500" },
] as const satisfies ReadonlyArray<{
  value: SignalColor;
  label: string;
  active: string;
}>;

export function BridgeTrafficLight({ bridgeId }: { bridgeId: string }) {
  const { isConnected, signals, requestSignal } = useWebSocket();
  const [choice, setChoice] = useState<SignalMode | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const device = signals[bridgeId];
  const signal = isConnected ? device?.signal : null;
  const applied = colors.find(({ value }) => value === signal?.color);
  const selected = choice ?? signal?.mode ?? "auto";
  const status = !isConnected
    ? "Connecting to the backend"
    : !device?.online
      ? "Device offline"
      : "Waiting for the device to report its light";
  const interlocked =
    signal && signal.mode !== "auto" && signal.mode !== signal.color;

  return (
    <section
      aria-label="Bridge traffic light"
      className="space-y-3 rounded-xl border border-slate-200 p-3"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <TrafficCone aria-hidden="true" className="size-4 text-indigo-600" />
        Traffic light
      </h3>
      <div
        role="status"
        className="flex items-center gap-3 rounded-lg bg-slate-50 p-2.5"
      >
        <div
          aria-hidden="true"
          className="flex gap-1 rounded-full bg-slate-900 p-1.5"
        >
          {colors.map(({ value, active }) => (
            <span
              key={value}
              className={`size-3 rounded-full ${applied?.value === value ? active : "bg-slate-600"}`}
            />
          ))}
        </div>
        <div>
          <p className="text-sm font-semibold text-slate-900">
            {applied ? `${applied.label} · Device reported` : status}
          </p>
          {signal && (
            <p className="text-xs text-slate-600">
              {signal.mode === "auto"
                ? "Automatic mode"
                : `${colors.find(({ value }) => value === signal.mode)?.label} override`}
              {interlocked &&
                ` · Automatic protection is holding ${signal.automatic}`}
            </p>
          )}
        </div>
      </div>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          setSendError(null);
          if (!requestSignal(bridgeId, selected)) {
            setSendError(
              "The connection dropped before the request could be sent.",
            );
            return;
          }
          setChoice(null);
        }}
      >
        <Label htmlFor={`signal-${bridgeId}`}>Override light</Label>
        <div className="flex flex-wrap items-center gap-2">
          <select
            id={`signal-${bridgeId}`}
            value={selected}
            disabled={!signal || !!device?.pending}
            onChange={(event) => setChoice(event.target.value as SignalMode)}
            className="h-9 min-w-32 flex-1 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-900 disabled:opacity-50"
          >
            <option value="auto">Automatic</option>
            {colors.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <Button
            type="submit"
            size="sm"
            disabled={!signal || !!device?.pending}
          >
            {device?.pending ? "Awaiting device…" : "Apply"}
          </Button>
        </div>
        <p className="text-xs text-slate-600">
          Overrides last five minutes. Automatic caution and stop take priority.
        </p>
        {(sendError || device?.error) && (
          <p role="alert" className="text-sm text-red-700">
            {sendError ?? device?.error}
          </p>
        )}
      </form>
    </section>
  );
}
