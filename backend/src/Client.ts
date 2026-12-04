import WebSocket from "ws"
import type { Hub } from "./Hub"
import { isSignalMode, parseMessage } from "./signal"

export class Client {
  constructor(
    public readonly ws: WebSocket,
    public readonly id: string,
    hub: Hub
  ) {
    ws.on("close", () => hub.removeClient(this))
    ws.on("error", () => ws.terminate())
    ws.on("message", (data, isBinary) => {
      if (isBinary) return
      const message = parseMessage(data)
      if (message?.type !== "signal_override" || typeof message.bridgeId !== "string" || !isSignalMode(message.mode))
        return

      const device = hub.getDevice(message.bridgeId)
      const reason = device?.ownerId === this.id ? device.requestOverride(message.mode) : "The bridge is unavailable."
      if (reason) this.send({ type: "signal_error", bridgeId: message.bridgeId, reason })
    })
  }

  send(message: object) {
    if (this.ws.readyState !== WebSocket.OPEN) return
    if (this.ws.bufferedAmount > 256 * 1024) {
      this.ws.terminate()
      return
    }
    this.ws.send(JSON.stringify(message))
  }
}
