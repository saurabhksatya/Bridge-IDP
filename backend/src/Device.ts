import WebSocket from "ws"
import { randomUUID } from "crypto"
import type { Hub } from "./Hub"
import { db } from "./db"
import { isSignalColor, isSignalMode, parseMessage, type SignalColor, type SignalMode } from "./signal"

interface SignalState {
  color: SignalColor
  automatic: SignalColor
  mode: SignalMode
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

export class Device {
  private signal: SignalState | null = null
  private pending: { id: string; mode: SignalMode; timeout: NodeJS.Timeout } | null = null

  constructor(
    public readonly ws: WebSocket,
    public readonly id: string,
    private readonly hub: Hub,
    public readonly ownerId: string
  ) {
    ws.on("message", (data, isBinary) => {
      if (isBinary) return
      void this.handleMessage(data).catch((error) => {
        console.error(`Could not store telemetry for bridge ${id}`, error)
      })
    })
    ws.on("close", () => {
      this.clearPending()
      hub.removeDevice(this)
    })
    ws.on("error", () => ws.terminate())
  }

  snapshot(online = true) {
    return {
      type: "signal_state",
      bridgeId: this.id,
      online,
      signal: online ? this.signal : null,
      pending: online ? (this.pending?.mode ?? null) : null,
    }
  }

  requestOverride(mode: SignalMode) {
    if (!this.signal || this.ws.readyState !== WebSocket.OPEN) return "The device has not reported a light yet."
    if (this.pending) return "Wait for the device to confirm the previous request."

    const id = randomUUID()
    const timeout = setTimeout(() => {
      this.clearPending()
      if (this.hub.getDevice(this.id) !== this) return
      this.hub.broadcast(this.ownerId, {
        ...this.snapshot(),
        error: "The device did not confirm the requested light change.",
      })
    }, 4500)
    this.pending = { id, mode, timeout }
    this.ws.send(`signal:${mode}:${id}`, (error) => {
      if (error) this.ws.terminate()
    })
    this.hub.broadcast(this.ownerId, this.snapshot())
    return null
  }

  private clearPending() {
    if (this.pending) clearTimeout(this.pending.timeout)
    this.pending = null
  }

  private async handleMessage(data: WebSocket.RawData) {
    if (this.hub.getDevice(this.id) !== this) return
    const message = parseMessage(data)
    if (!message) return

    if (message.type === "signal_state") {
      const { color, automatic, mode, commandId } = message
      if (!isSignalColor(color) || !isSignalColor(automatic) || !isSignalMode(mode)) return
      if (this.pending && commandId === this.pending.id && mode === this.pending.mode) this.clearPending()
      this.signal = { color, automatic, mode }
      this.hub.broadcast(this.ownerId, this.snapshot())
      return
    }

    const { weight, peakAccel, rmsAccel, frequency } = message
    if (!isNumber(weight) || !isNumber(peakAccel) || !isNumber(rmsAccel) || !isNumber(frequency)) return

    const status = weight > 150 || rmsAccel > 0.15 ? "DANGER" : weight > 130 || rmsAccel > 0.08 ? "WARNING" : "SAFE"
    const record = await db.records.create({
      data: { bridgeId: this.id, weight, peakAccel, rmsAccel, frequency, status },
    })
    if (this.hub.getDevice(this.id) === this) {
      this.hub.broadcast(this.ownerId, { ...record, createdAt: record.createdAt.toISOString() })
    }
  }
}
