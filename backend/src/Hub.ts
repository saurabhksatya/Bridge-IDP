import type { Device } from "./Device"
import type { Client } from "./Client"

export class Hub {
  private devices = new Map<string, Device>()
  private clients = new Map<string, Set<Client>>()

  addDevice(device: Device) {
    const previous = this.devices.get(device.id)
    this.devices.set(device.id, device)
    previous?.ws.terminate()
    if (previous && previous.ownerId !== device.ownerId) {
      this.broadcast(previous.ownerId, previous.snapshot(false))
    }
    this.broadcast(device.ownerId, device.snapshot())
  }

  removeDevice(device: Device) {
    if (this.devices.get(device.id) !== device) return
    this.devices.delete(device.id)
    this.broadcast(device.ownerId, device.snapshot(false))
  }

  getDevice(id: string) {
    return this.devices.get(id)
  }

  addClient(client: Client) {
    const connections = this.clients.get(client.id) ?? new Set<Client>()
    connections.add(client)
    this.clients.set(client.id, connections)
    for (const device of this.devices.values()) {
      if (device.ownerId === client.id) client.send(device.snapshot())
    }
  }

  removeClient(client: Client) {
    const connections = this.clients.get(client.id)
    connections?.delete(client)
    if (connections?.size === 0) this.clients.delete(client.id)
  }

  broadcast(ownerId: string, message: object) {
    for (const client of this.clients.get(ownerId) ?? []) client.send(message)
  }
}
