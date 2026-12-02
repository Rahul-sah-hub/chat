import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

interface PeerRecord {
  peerId: string;
  name: string;
  publicKey: string;
  deviceHint: string;
  joinedAt: number;
  lastSeen: number;
  status: 'online' | 'away';
  scope: string;
  socket: WebSocket | null;
}

interface IncomingSignal {
  type: string;
  peerId?: string;
  name?: string;
  publicKey?: string;
  deviceHint?: string;
  roomCode?: string;
  roomToken?: string;
  to?: string;
  from?: string;
  payload?: unknown;
  roomId?: string;
}

interface QueuedRelayPacket {
  type: 'relay-message' | 'relay-ack' | 'room-broadcast';
  from: string;
  roomId?: string;
  payload: unknown;
  queuedAt: number;
}

interface PrivateRoomRecord {
  roomCode: string;
  title: string;
  salt: string;
  passwordHash: Buffer;
  tokens: Set<string>;
  createdAt: number;
  lastActivity: number;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const AWAY_TTL_MS = 6 * 60 * 60 * 1000; // Keep sleeping/cross-city mobile peers buffered for 6 hours
const ROOM_IDLE_TTL_MS = 24 * 60 * 60 * 1000; // Prune completely idle private rooms after 24 hours
const MAX_QUEUED_PER_PEER = 200;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 8;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_REGEX = /^[A-Z0-9]{6,12}$/;
const ROOM_STORE_PATH = path.join(os.tmpdir(), 'nearchat-private-rooms.json');

function generateRoomCode(existing: Map<string, PrivateRoomRecord>): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    const bytes = crypto.randomBytes(8);
    let code = '';
    for (let i = 0; i < 8; i++) {
      code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
    }
    if (!existing.has(code)) {
      return code;
    }
  }
  return crypto.randomBytes(5).toString('hex').toUpperCase();
}

function hashPassword(password: string, salt: string): Buffer {
  return crypto.scryptSync(password, salt, 64);
}

function verifyPassword(password: string, salt: string, expectedHash: Buffer): boolean {
  const actual = crypto.scryptSync(password, salt, 64);
  if (actual.length !== expectedHash.length) return false;
  return crypto.timingSafeEqual(actual, expectedHash);
}

function getClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function getLanAddresses(): string[] {
  const interfaces = os.networkInterfaces();
  const addresses: string[] = [];
  for (const name of Object.keys(interfaces)) {
    const entries = interfaces[name];
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }
  return addresses;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  const peers = new Map<string, PeerRecord>();
  const socketToPeerId = new Map<WebSocket, string>();
  const pendingQueue = new Map<string, QueuedRelayPacket[]>();
  const privateRooms = new Map<string, PrivateRoomRecord>();
  const joinRateLimits = new Map<string, RateLimitEntry>();

  function loadPersistedRooms() {
    try {
      if (!fs.existsSync(ROOM_STORE_PATH)) return;
      const raw = fs.readFileSync(ROOM_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Array<{
        roomCode: string;
        title: string;
        salt: string;
        passwordHashHex: string;
        tokens: string[];
        createdAt: number;
        lastActivity: number;
      }>;
      if (!Array.isArray(parsed)) return;
      const now = Date.now();
      for (const item of parsed) {
        if (!item?.roomCode || !item?.salt || !item?.passwordHashHex) continue;
        if (now - (item.lastActivity || 0) > ROOM_IDLE_TTL_MS) continue;
        privateRooms.set(item.roomCode, {
          roomCode: item.roomCode,
          title: item.title || 'Private Room',
          salt: item.salt,
          passwordHash: Buffer.from(item.passwordHashHex, 'hex'),
          tokens: new Set(Array.isArray(item.tokens) ? item.tokens : []),
          createdAt: item.createdAt || now,
          lastActivity: item.lastActivity || now,
        });
      }
    } catch {
      // Ignore corrupt/missing persisted cache
    }
  }

  function persistRooms() {
    try {
      const serialized = Array.from(privateRooms.values()).map((r) => ({
        roomCode: r.roomCode,
        title: r.title,
        salt: r.salt,
        passwordHashHex: r.passwordHash.toString('hex'),
        tokens: Array.from(r.tokens).slice(-50),
        createdAt: r.createdAt,
        lastActivity: r.lastActivity,
      }));
      fs.writeFileSync(ROOM_STORE_PATH, JSON.stringify(serialized), { mode: 0o600 });
    } catch {
      // Ignore ephemeral filesystem write issues
    }
  }

  loadPersistedRooms();

  function pruneIdleState() {
    const now = Date.now();
    for (const [id, peer] of peers.entries()) {
      if (peer.status === 'away' && now - peer.lastSeen > AWAY_TTL_MS) {
        peers.delete(id);
        pendingQueue.delete(id);
      }
    }
    let roomsPruned = false;
    for (const [code, room] of privateRooms.entries()) {
      if (now - room.lastActivity > ROOM_IDLE_TTL_MS) {
        privateRooms.delete(code);
        roomsPruned = true;
      }
    }
    if (roomsPruned) {
      persistRooms();
    }
    for (const [key, entry] of joinRateLimits.entries()) {
      if (now > entry.resetAt) {
        joinRateLimits.delete(key);
      }
    }
  }

  function hasValidRoomToken(roomCode: string, token: string): PrivateRoomRecord | null {
    const normalized = roomCode.trim().toUpperCase();
    if (!ROOM_CODE_REGEX.test(normalized) || typeof token !== 'string' || token.length < 32) {
      return null;
    }
    const room = privateRooms.get(normalized);
    if (!room) return null;
    for (const validToken of room.tokens) {
      const a = Buffer.from(validToken, 'utf8');
      const b = Buffer.from(token, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return room;
      }
    }
    return null;
  }

  function broadcastPeers(targetScope: string) {
    pruneIdleState();
    const scopedPeers = Array.from(peers.values()).filter((p) => p.scope === targetScope);
    const list = scopedPeers.map((p) => ({
      peerId: p.peerId,
      name: p.name,
      publicKey: p.publicKey,
      deviceHint: p.deviceHint,
      joinedAt: p.joinedAt,
      status: p.status,
    }));

    const message = JSON.stringify({ type: 'peers', peers: list });
    for (const peer of scopedPeers) {
      if (peer.socket && peer.socket.readyState === WebSocket.OPEN) {
        peer.socket.send(message);
      }
    }
  }

  function queuePacketForPeer(peerId: string, packet: QueuedRelayPacket) {
    const list = pendingQueue.get(peerId) ?? [];
    if (list.length < MAX_QUEUED_PER_PEER) {
      list.push(packet);
      pendingQueue.set(peerId, list);
    }
  }

  function flushPendingForPeer(peerId: string, ws: WebSocket) {
    const queued = pendingQueue.get(peerId);
    if (!queued || queued.length === 0) return;
    pendingQueue.delete(peerId);
    const cutoff = Date.now() - AWAY_TTL_MS;
    for (const item of queued) {
      if (item.queuedAt >= cutoff && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: item.type,
            from: item.from,
            ...(item.roomId ? { roomId: item.roomId } : {}),
            payload: item.payload,
          }),
        );
      }
    }
  }

  // Create a password-protected private room
  app.post('/api/rooms', (req, res) => {
    pruneIdleState();
    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (password.trim().length < 4 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 4 and 128 characters.' });
      return;
    }

    const title = rawTitle.slice(0, 40) || 'Private Room';
    const roomCode = generateRoomCode(privateRooms);
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(password, salt);
    const roomToken = crypto.randomBytes(32).toString('hex');
    const now = Date.now();

    privateRooms.set(roomCode, {
      roomCode,
      title,
      salt,
      passwordHash,
      tokens: new Set([roomToken]),
      createdAt: now,
      lastActivity: now,
    });
    persistRooms();

    res.status(201).json({
      roomCode,
      title,
      roomToken,
    });
  });

  // Safe public room lookup (only returns existence & title; never leaks secrets or members)
  app.get('/api/rooms/:code', (req, res) => {
    pruneIdleState();
    const code = (req.params.code || '').trim().toUpperCase();
    if (!ROOM_CODE_REGEX.test(code)) {
      res.status(400).json({ exists: false, error: 'Invalid room code format.' });
      return;
    }
    const room = privateRooms.get(code);
    if (!room) {
      res.json({ exists: false });
      return;
    }
    res.json({
      exists: true,
      roomCode: room.roomCode,
      title: room.title,
    });
  });

  // Verify room password and issue a room session token
  app.post('/api/rooms/join', (req, res) => {
    pruneIdleState();
    const code = typeof req.body?.roomCode === 'string' ? req.body.roomCode.trim().toUpperCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!ROOM_CODE_REGEX.test(code)) {
      res.status(400).json({ error: 'Invalid room code.' });
      return;
    }
    if (!password) {
      res.status(400).json({ error: 'Enter the room password.' });
      return;
    }

    const limitKey = `${getClientIp(req)}:${code}`;
    const now = Date.now();
    const rate = joinRateLimits.get(limitKey);
    if (rate && rate.resetAt > now && rate.count >= RATE_LIMIT_MAX_ATTEMPTS) {
      res.status(429).json({
        error: 'Too many incorrect password attempts. Wait a few minutes and try again.',
      });
      return;
    }

    const room = privateRooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Private room not found or expired.' });
      return;
    }

    const valid = verifyPassword(password, room.salt, room.passwordHash);
    if (!valid) {
      const nextCount = rate && rate.resetAt > now ? rate.count + 1 : 1;
      joinRateLimits.set(limitKey, {
        count: nextCount,
        resetAt: rate && rate.resetAt > now ? rate.resetAt : now + RATE_LIMIT_WINDOW_MS,
      });
      res.status(401).json({ error: 'Incorrect room password.' });
      return;
    }

    joinRateLimits.delete(limitKey);
    const roomToken = crypto.randomBytes(32).toString('hex');
    room.tokens.add(roomToken);
    room.lastActivity = now;
    persistRooms();

    res.json({
      roomCode: room.roomCode,
      title: room.title,
      roomToken,
    });
  });

  wss.on('connection', (ws: WebSocket) => {
    ws.on('message', (raw: Buffer | string) => {
      let data: IncomingSignal;
      try {
        data = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8')) as IncomingSignal;
      } catch {
        return;
      }

      if (data.type === 'ping') {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'pong' }));
        }
        return;
      }

      if (data.type === 'announce' && typeof data.peerId === 'string' && typeof data.name === 'string') {
        const cleanPeerId = data.peerId.slice(0, 64);
        const cleanName = data.name.trim().slice(0, 40) || 'Device';
        const cleanKey = typeof data.publicKey === 'string' ? data.publicKey : '';
        const cleanHint = typeof data.deviceHint === 'string' ? data.deviceHint.slice(0, 40) : 'Browser';
        const prev = peers.get(cleanPeerId);

        let nextScope = 'public';
        if (typeof data.roomCode === 'string' && data.roomCode.trim().length > 0) {
          const verifiedRoom = hasValidRoomToken(data.roomCode, data.roomToken || '');
          if (!verifiedRoom) {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'room-auth-error',
                  roomCode: data.roomCode.trim().toUpperCase(),
                  error: 'Private room session expired or password required.',
                }),
              );
            }
            return;
          }
          verifiedRoom.lastActivity = Date.now();
          nextScope = `room:${verifiedRoom.roomCode}`;
        }

        const prevScope = prev?.scope;
        peers.set(cleanPeerId, {
          peerId: cleanPeerId,
          name: cleanName,
          publicKey: cleanKey,
          deviceHint: cleanHint,
          joinedAt: prev?.joinedAt ?? Date.now(),
          lastSeen: Date.now(),
          status: 'online',
          scope: nextScope,
          socket: ws,
        });
        socketToPeerId.set(ws, cleanPeerId);

        if (prevScope && prevScope !== nextScope) {
          broadcastPeers(prevScope);
        }
        broadcastPeers(nextScope);
        flushPendingForPeer(cleanPeerId, ws);
        return;
      }

      if (
        (data.type === 'signal' || data.type === 'relay-message' || data.type === 'relay-ack') &&
        typeof data.to === 'string'
      ) {
        const senderId = socketToPeerId.get(ws);
        if (!senderId) return;
        const sender = peers.get(senderId);
        const target = peers.get(data.to);
        if (!sender || !target || sender.scope !== target.scope) return;

        if (target.socket && target.socket.readyState === WebSocket.OPEN) {
          target.socket.send(
            JSON.stringify({
              type: data.type,
              from: senderId,
              payload: data.payload,
            }),
          );
        } else if (data.type === 'relay-message' || data.type === 'relay-ack') {
          queuePacketForPeer(data.to, {
            type: data.type,
            from: senderId,
            payload: data.payload,
            queuedAt: Date.now(),
          });
        }
        return;
      }

      if (data.type === 'room-broadcast' && typeof data.roomId === 'string') {
        const senderId = socketToPeerId.get(ws);
        if (!senderId) return;
        const sender = peers.get(senderId);
        if (!sender) return;

        // Enforce strict room scope isolation
        const expectedPrefix =
          sender.scope === 'public'
            ? 'room:local-wifi'
            : `private-room:${sender.scope.replace(/^room:/, '')}`;
        if (data.roomId !== expectedPrefix) {
          return;
        }

        if (sender.scope.startsWith('room:')) {
          const roomCode = sender.scope.replace(/^room:/, '');
          const room = privateRooms.get(roomCode);
          if (room) room.lastActivity = Date.now();
        }

        const outbound = JSON.stringify({
          type: 'room-broadcast',
          from: senderId,
          roomId: data.roomId,
          payload: data.payload,
        });

        for (const [id, peer] of peers.entries()) {
          if (id === senderId || peer.scope !== sender.scope) continue;
          if (peer.socket && peer.socket.readyState === WebSocket.OPEN) {
            peer.socket.send(outbound);
          } else if (peer.status === 'away') {
            queuePacketForPeer(id, {
              type: 'room-broadcast',
              from: senderId,
              roomId: data.roomId,
              payload: data.payload,
              queuedAt: Date.now(),
            });
          }
        }
      }
    });

    ws.on('close', () => {
      const peerId = socketToPeerId.get(ws);
      socketToPeerId.delete(ws);
      if (peerId) {
        const current = peers.get(peerId);
        if (current && current.socket === ws) {
          current.status = 'away';
          current.lastSeen = Date.now();
          current.socket = null;
          broadcastPeers(current.scope);
        }
      }
    });
  });

  app.get('/api/lan-info', (_req, res) => {
    res.json({
      port: PORT,
      addresses: getLanAddresses(),
      connectedCount: peers.size,
    });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    const ips = getLanAddresses();
    console.log(`NearChat local server listening on http://localhost:${PORT}`);
    if (ips.length > 0) {
      console.log(`Same Wi-Fi LAN URLs: ${ips.map((ip) => `http://${ip}:${PORT}`).join(', ')}`);
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
