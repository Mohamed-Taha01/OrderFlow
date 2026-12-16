import { io, type Socket } from 'socket.io-client'

/** Connects to the API realtime namespace. Call `connect()` when a screen needs it. */
export function createRealtimeSocket(): Socket {
  return io('/realtime', { autoConnect: false })
}
