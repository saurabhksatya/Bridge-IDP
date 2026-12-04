import { WebSocketServer } from "ws"
import { createServer } from "http"
import { Hub } from "./Hub"
import { Device } from "./Device"
import { Client } from "./Client"
import { env } from "./LoadEnv"
import { db } from "./db"

const hub = new Hub()
const server = createServer((req, res) => {
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/plain" })
    res.end("Server is online")
    return
  }
  res.writeHead(404).end()
})
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 })

server.on("upgrade", (req, socket, head) => {
  const onError = () => socket.destroy()
  const timeout = setTimeout(() => socket.destroy(), 5000)
  socket.on("error", onError)

  const authenticate = async () => {
    const path = (req.url ?? "").split("?")[0].split("/")
    const [, type, id, secret] = path
    if (path.length !== 4 || (type !== "device" && type !== "client") || !id || !secret) {
      socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n")
      return
    }

    let ownerId: string
    if (type === "device") {
      const bridge = await db.bridge.findFirst({
        where: { id, secretKey: secret },
        select: { userId: true },
      })
      if (!bridge?.userId) {
        socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n")
        return
      }
      ownerId = bridge.userId
    } else {
      const user = await db.user.findFirst({ where: { id, secret }, select: { id: true } })
      if (!user) {
        socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n")
        return
      }
      ownerId = user.id
    }

    if (socket.destroyed || !socket.writable) return
    wss.handleUpgrade(req, socket, head, (ws) => {
      socket.removeListener("error", onError)
      let alive = true
      ws.on("pong", () => {
        alive = true
      })
      const heartbeat = setInterval(() => {
        if (!alive) {
          ws.terminate()
          return
        }
        alive = false
        ws.ping()
        if (type === "client") ws.send('{"type":"heartbeat"}')
      }, 5000)
      ws.once("close", () => clearInterval(heartbeat))

      if (type === "device") {
        hub.addDevice(new Device(ws, id, hub, ownerId))
      } else {
        hub.addClient(new Client(ws, ownerId, hub))
      }
    })
  }

  void authenticate()
    .catch((error) => {
      console.error("WebSocket authentication failed", error)
      if (!socket.destroyed) socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n")
    })
    .finally(() => clearTimeout(timeout))
})

const port = process.env.PORT ?? 8080
server.listen(Number(port), () => {
  console.log(`WebSocket server is running at port ${port} in ${env.NODE_ENV} mode`)
})
