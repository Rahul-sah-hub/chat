import type { BluetoothDeviceSummary, PeerInfo } from '../types/chat';

interface LanPeerPayload {
  peerId: string;
  name: string;
  publicKey: string;
  deviceHint: string;
  joinedAt: number;
  status?: 'online' | 'away';
}

interface BroadcastPacket {
  type: 'presence' | 'leave' | 'chat' | 'ack';
  from: string;
  to?: string;
  name?: string;
  publicKey?: string;
  deviceHint?: string;
  payload?: unknown;
}

export interface BluetoothCapabilities {
  supported: boolean;
  reason: string;
}

interface WebBluetoothCharacteristic {
  writeValue: (data: BufferSource) => Promise<void>;
  startNotifications: () => Promise<WebBluetoothCharacteristic>;
  addEventListener: (event: string, listener: (ev: Event) => void) => void;
  value?: DataView;
}

interface WebBluetoothService {
  getCharacteristic: (uuid: string) => Promise<WebBluetoothCharacteristic>;
}

interface WebBluetoothGattServer {
  connected: boolean;
  connect: () => Promise<WebBluetoothGattServer>;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<WebBluetoothService>;
}

interface WebBluetoothDevice {
  id: string;
  name?: string;
  gatt?: WebBluetoothGattServer;
  addEventListener: (event: string, listener: () => void) => void;
}

interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<WebBluetoothDevice>;
  };
}

export const NORDIC_UART_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const NORDIC_UART_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
export const NORDIC_UART_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';

export function getDeviceHint(): string {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS Safari';
  if (/Android/i.test(ua)) return 'Android';
  if (/Mac/i.test(ua)) return 'macOS';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Web Browser';
}

export function getBluetoothCapabilities(): BluetoothCapabilities {
  if (typeof window === 'undefined') {
    return { supported: false, reason: 'Not running in a browser.' };
  }
  if (!window.isSecureContext) {
    return {
      supported: false,
      reason: 'Web Bluetooth requires HTTPS or localhost. On plain HTTP LAN IPs, use Same Wi-Fi or QR/Pairing Code instead.',
    };
  }
  const nav = navigator as NavigatorWithBluetooth;
  if (!nav.bluetooth) {
    const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    return {
      supported: false,
      reason: isIOS
        ? 'Apple Safari on iOS/iPadOS does not implement Web Bluetooth. Use Wi-Fi Hotspot + QR Pairing Code instead.'
        : 'Web Bluetooth is not supported in this browser (available in Chrome, Edge, and Android Chrome).',
    };
  }
  return {
    supported: true,
    reason:
      'GATT Client mode available: can scan and message BLE UART hardware relays, but browsers cannot act as a Bluetooth peripheral for another browser.',
  };
}

export class LocalDiscoveryService {
  private ws: WebSocket | null = null;
  private bc: BroadcastChannel | null = null;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private wsPingTimer: number | null = null;
  private stopped = false;
  private wakeListenerBound = false;

  private selfPeerId: string;
  private selfName: string;
  private selfPublicKey: string;
  private privateRoom: { roomCode: string; roomToken: string } | null = null;

  private lanPeers = new Map<string, PeerInfo>();
  private tabPeers = new Map<string, PeerInfo>();
  private bluetoothSessions = new Map<
    string,
    {
      device: WebBluetoothDevice;
      rxChar: WebBluetoothCharacteristic | null;
      summary: BluetoothDeviceSummary;
    }
  >();

  public onPeersChanged: (peers: PeerInfo[]) => void = () => {};
  public onLanStatusChanged: (connected: boolean) => void = () => {};
  public onWake: () => void = () => {};
  public onRoomAuthError: (roomCode: string, message: string) => void = () => {};
  public onSignalReceived: (from: string, payload: unknown) => void = () => {};
  public onRelayMessage: (from: string, payload: unknown) => void = () => {};
  public onRelayAck: (from: string, payload: unknown) => void = () => {};
  public onRoomBroadcast: (from: string, roomId: string, payload: unknown) => void = () => {};
  public onBroadcastChat: (from: string, name: string, publicKey: string, payload: unknown) => void = () => {};
  public onBroadcastAck: (from: string, payload: unknown) => void = () => {};
  public onBluetoothMessage: (deviceId: string, deviceName: string, text: string) => void = () => {};
  public onBluetoothDevicesChanged: (devices: BluetoothDeviceSummary[]) => void = () => {};

  constructor(peerId: string, name: string, publicKey: string) {
    this.selfPeerId = peerId;
    this.selfName = name;
    this.selfPublicKey = publicKey;
  }

  private handleWakeEvent = () => {
    if (this.stopped) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    this.ensureLanConnected();
    this.announceBroadcast();
    this.onWake();
  };

  public ensureLanConnected() {
    if (this.stopped) return;
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
      if (this.reconnectTimer !== null) {
        window.clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      this.connectLanSocket();
    } else if (this.ws.readyState === WebSocket.OPEN) {
      this.announceLan();
    }
  }

  public start() {
    this.stopped = false;
    this.startBroadcastChannel();
    this.connectLanSocket();

    if (!this.wakeListenerBound && typeof window !== 'undefined') {
      this.wakeListenerBound = true;
      document.addEventListener('visibilitychange', this.handleWakeEvent);
      window.addEventListener('pageshow', this.handleWakeEvent);
      window.addEventListener('focus', this.handleWakeEvent);
      window.addEventListener('online', this.handleWakeEvent);
    }
  }

  public stop() {
    this.stopped = true;
    if (this.wakeListenerBound && typeof window !== 'undefined') {
      this.wakeListenerBound = false;
      document.removeEventListener('visibilitychange', this.handleWakeEvent);
      window.removeEventListener('pageshow', this.handleWakeEvent);
      window.removeEventListener('focus', this.handleWakeEvent);
      window.removeEventListener('online', this.handleWakeEvent);
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.wsPingTimer !== null) {
      window.clearInterval(this.wsPingTimer);
      this.wsPingTimer = null;
    }
    if (this.bc) {
      this.postBroadcast({ type: 'leave', from: this.selfPeerId });
      this.bc.close();
      this.bc = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    for (const session of this.bluetoothSessions.values()) {
      session.device.gatt?.disconnect();
    }
    this.bluetoothSessions.clear();
  }

  public updateIdentity(name: string, publicKey: string) {
    this.selfName = name;
    this.selfPublicKey = publicKey;
    this.announceLan();
    this.announceBroadcast();
  }

  public setPrivateRoom(room: { roomCode: string; roomToken: string } | null) {
    const changed =
      this.privateRoom?.roomCode !== room?.roomCode ||
      this.privateRoom?.roomToken !== room?.roomToken;
    this.privateRoom = room;
    if (changed) {
      this.lanPeers.clear();
      this.emitMergedPeers();
    }
    this.ensureLanConnected();
  }

  public getPrivateRoomCode(): string | null {
    return this.privateRoom?.roomCode ?? null;
  }

  private emitMergedPeers() {
    const merged = new Map<string, PeerInfo>();
    for (const [id, peer] of this.tabPeers.entries()) {
      merged.set(id, peer);
    }
    for (const [id, peer] of this.lanPeers.entries()) {
      merged.set(id, peer);
    }
    this.onPeersChanged(Array.from(merged.values()));
  }

  private startBroadcastChannel() {
    if (typeof BroadcastChannel === 'undefined') return;
    this.bc = new BroadcastChannel('nearchat-local-tabs');
    this.bc.onmessage = (event: MessageEvent<BroadcastPacket>) => {
      const msg = event.data;
      if (!msg || msg.from === this.selfPeerId) return;

      if (msg.type === 'presence') {
        const isNew = !this.tabPeers.has(msg.from);
        this.tabPeers.set(msg.from, {
          peerId: msg.from,
          name: msg.name || 'Local Tab',
          publicKey: msg.publicKey || '',
          deviceHint: msg.deviceHint || 'Same Device Tab',
          source: 'broadcast',
          connectionState: 'connected',
          transport: 'broadcast',
          lastSeen: Date.now(),
        });
        this.emitMergedPeers();
        if (isNew) {
          this.announceBroadcast();
        }
      } else if (msg.type === 'leave') {
        this.tabPeers.delete(msg.from);
        this.emitMergedPeers();
      } else if (msg.type === 'chat' && (!msg.to || msg.to === this.selfPeerId)) {
        this.onBroadcastChat(msg.from, msg.name || 'Local Tab', msg.publicKey || '', msg.payload);
      } else if (msg.type === 'ack' && msg.to === this.selfPeerId) {
        this.onBroadcastAck(msg.from, msg.payload);
      }
    };

    this.announceBroadcast();
    this.heartbeatTimer = window.setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const [id, peer] of this.tabPeers.entries()) {
        if (now - peer.lastSeen > 15000) {
          this.tabPeers.delete(id);
          changed = true;
        }
      }
      if (changed) this.emitMergedPeers();
      this.announceBroadcast();
    }, 5000);
  }

  private announceBroadcast() {
    this.postBroadcast({
      type: 'presence',
      from: this.selfPeerId,
      name: this.selfName,
      publicKey: this.selfPublicKey,
      deviceHint: `${getDeviceHint()} · Tab`,
    });
  }

  private postBroadcast(packet: BroadcastPacket) {
    try {
      this.bc?.postMessage(packet);
    } catch {
      // Ignore closed channel
    }
  }

  public sendBroadcastChat(toPeerId: string | undefined, payload: unknown) {
    this.postBroadcast({
      type: 'chat',
      from: this.selfPeerId,
      to: toPeerId,
      name: this.selfName,
      publicKey: this.selfPublicKey,
      payload,
    });
  }

  public sendBroadcastAck(toPeerId: string, payload: unknown) {
    this.postBroadcast({
      type: 'ack',
      from: this.selfPeerId,
      to: toPeerId,
      payload,
    });
  }

  private connectLanSocket() {
    if (this.stopped) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      // Still attempt localhost/LAN IP if hosted locally, but gracefully back off on error
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    try {
      const socket = new WebSocket(url);
      this.ws = socket;

      socket.onopen = () => {
        this.onLanStatusChanged(true);
        this.announceLan();
        if (this.wsPingTimer !== null) {
          window.clearInterval(this.wsPingTimer);
        }
        this.wsPingTimer = window.setInterval(() => {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 15000);
      };

      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as {
            type: string;
            peers?: LanPeerPayload[];
            from?: string;
            roomId?: string;
            roomCode?: string;
            error?: string;
            payload?: unknown;
          };

          if (data.type === 'pong') return;

          if (data.type === 'room-auth-error') {
            this.privateRoom = null;
            this.lanPeers.clear();
            this.emitMergedPeers();
            this.onRoomAuthError(data.roomCode || '', data.error || 'Private room session expired.');
            return;
          }

          if (data.type === 'peers' && Array.isArray(data.peers)) {
            this.lanPeers.clear();
            for (const item of data.peers) {
              if (item.peerId === this.selfPeerId) continue;
              this.lanPeers.set(item.peerId, {
                peerId: item.peerId,
                name: item.name,
                publicKey: item.publicKey,
                deviceHint: item.deviceHint,
                source: 'lan',
                connectionState: 'disconnected',
                lanPresence: item.status || 'online',
                lastSeen: Date.now(),
              });
            }
            this.emitMergedPeers();
          } else if (data.type === 'signal' && data.from) {
            this.onSignalReceived(data.from, data.payload);
          } else if (data.type === 'relay-message' && data.from) {
            this.onRelayMessage(data.from, data.payload);
          } else if (data.type === 'relay-ack' && data.from) {
            this.onRelayAck(data.from, data.payload);
          } else if (data.type === 'room-broadcast' && data.from && data.roomId) {
            this.onRoomBroadcast(data.from, data.roomId, data.payload);
          }
        } catch {
          // Ignore malformed message
        }
      };

      socket.onclose = () => {
        if (this.wsPingTimer !== null) {
          window.clearInterval(this.wsPingTimer);
          this.wsPingTimer = null;
        }
        this.onLanStatusChanged(false);
        this.lanPeers.clear();
        this.emitMergedPeers();
        if (!this.stopped) {
          this.reconnectTimer = window.setTimeout(() => this.connectLanSocket(), 2500);
        }
      };

      socket.onerror = () => {
        // Handled cleanly in onclose without noisy unhandled exceptions
      };
    } catch {
      this.onLanStatusChanged(false);
    }
  }

  private announceLan() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: 'announce',
          peerId: this.selfPeerId,
          name: this.selfName,
          publicKey: this.selfPublicKey,
          deviceHint: getDeviceHint(),
          ...(this.privateRoom
            ? {
                roomCode: this.privateRoom.roomCode,
                roomToken: this.privateRoom.roomToken,
              }
            : {}),
        }),
      );
    }
  }

  public isLanConnected(): boolean {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  public sendSignal(toPeerId: string, payload: unknown): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'signal', to: toPeerId, payload }));
    return true;
  }

  public sendLanRelay(toPeerId: string, payload: unknown): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'relay-message', to: toPeerId, payload }));
    return true;
  }

  public sendLanAck(toPeerId: string, payload: unknown): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'relay-ack', to: toPeerId, payload }));
    return true;
  }

  public sendRoomBroadcast(roomId: string, payload: unknown): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'room-broadcast', roomId, payload }));
    return true;
  }

  public async scanAndConnectBluetooth(): Promise<BluetoothDeviceSummary> {
    const caps = getBluetoothCapabilities();
    if (!caps.supported) {
      throw new Error(caps.reason);
    }
    const nav = navigator as NavigatorWithBluetooth;
    const device = await nav.bluetooth!.requestDevice({
      acceptAllDevices: true,
      optionalServices: [NORDIC_UART_SERVICE],
    });

    const deviceName = device.name?.trim() || `BLE Device (${device.id.slice(0, 6)})`;
    let rxChar: WebBluetoothCharacteristic | null = null;
    let hasUartService = false;
    let note = 'Connected via BLE GATT.';

    if (device.gatt) {
      const server = await device.gatt.connect();
      try {
        const uartService = await server.getPrimaryService(NORDIC_UART_SERVICE);
        rxChar = await uartService.getCharacteristic(NORDIC_UART_RX);
        const txChar = await uartService.getCharacteristic(NORDIC_UART_TX);
        await txChar.startNotifications();
        txChar.addEventListener('characteristicvaluechanged', (ev: Event) => {
          const target = ev.target as unknown as WebBluetoothCharacteristic;
          if (!target?.value) return;
          const decoded = new TextDecoder().decode(target.value.buffer);
          this.onBluetoothMessage(device.id, deviceName, decoded);
        });
        hasUartService = true;
        note = 'Nordic UART BLE service active (TX/RX ready).';
      } catch {
        note =
          'Connected via BLE GATT, but device lacks Nordic UART messaging service. Use Wi-Fi Direct / Peer Code for browser-to-browser chat.';
      }

      device.addEventListener('gattserverdisconnected', () => {
        const existing = this.bluetoothSessions.get(device.id);
        if (existing) {
          existing.summary.connected = false;
          this.emitBluetoothDevices();
        }
      });
    }

    const summary: BluetoothDeviceSummary = {
      id: device.id,
      name: deviceName,
      connected: Boolean(device.gatt?.connected),
      hasUartService,
      note,
    };

    this.bluetoothSessions.set(device.id, { device, rxChar, summary });
    this.emitBluetoothDevices();
    return summary;
  }

  public async sendBluetoothText(deviceId: string, text: string): Promise<void> {
    const session = this.bluetoothSessions.get(deviceId);
    if (!session || !session.device.gatt?.connected) {
      throw new Error('Bluetooth device is disconnected.');
    }
    if (!session.rxChar) {
      throw new Error(
        'This Bluetooth peripheral does not expose a writable UART messaging characteristic.',
      );
    }
    const bytes = new TextEncoder().encode(text);
    await session.rxChar.writeValue(bytes);
  }

  public disconnectBluetooth(deviceId: string) {
    const session = this.bluetoothSessions.get(deviceId);
    if (session) {
      session.device.gatt?.disconnect();
      this.bluetoothSessions.delete(deviceId);
      this.emitBluetoothDevices();
    }
  }

  private emitBluetoothDevices() {
    this.onBluetoothDevicesChanged(
      Array.from(this.bluetoothSessions.values()).map((s) => ({ ...s.summary })),
    );
  }
}
