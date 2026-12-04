export type SignalColor = "green" | "yellow" | "red"
export type SignalMode = SignalColor | "auto"

export function isSignalColor(value: unknown): value is SignalColor {
  return value === "green" || value === "yellow" || value === "red"
}

export function isSignalMode(value: unknown): value is SignalMode {
  return value === "auto" || isSignalColor(value)
}

export function parseMessage(data: Buffer | ArrayBuffer | Buffer[]): Record<string, unknown> | null {
  try {
    const buffer = Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data)
    const text = buffer.toString()
    const message: unknown = JSON.parse(text)
    if (message && typeof message === "object" && !Array.isArray(message)) {
      return message as Record<string, unknown>
    }
  } catch {
    return null
  }
  return null
}
