import { Peer } from 'peerjs';

const ROOM_PREFIX = 'avabrawl-v1-';

const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    }
  ]
};

export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export class NetworkManager {
  constructor(callbacks) {
    this.cb = callbacks;
    this.peer = null;
    this.isHost = false;
    this.roomCode = null;
    this.localId = null;
    this.connections = new Map(); // host -> guest PeerId -> DataConnection
    this.hostConn = null; // guest -> host DataConnection
    this.lobby = {
      mode: '1v1',
      players: []
    };
  }

  destroy() {
    for (const conn of this.connections.values()) {
      try { conn.close(); } catch {}
    }
    this.connections.clear();
    if (this.hostConn) {
      try { this.hostConn.close(); } catch {}
      this.hostConn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
    this.isHost = false;
    this.roomCode = null;
    this.localId = null;
  }

  createRoom(playerName, elementId = 'fire', mode = '1v1') {
    this.destroy();
    this.isHost = true;
    this.roomCode = generateRoomCode();
    const peerId = `${ROOM_PREFIX}${this.roomCode}`;

    this.cb.onStatus?.('Menghubungkan ke PeerJS Cloud...');
    this.peer = new Peer(peerId, { config: ICE_CONFIG });

    this.peer.on('open', (id) => {
      this.localId = id;
      this.lobby = {
        mode,
        players: [
          {
            id,
            name: playerName || 'Host',
            team: 'A',
            elementId,
            ready: true,
            isHost: true
          }
        ]
      };
      this.updateUrlRoom(this.roomCode);
      this.cb.onLobbyUpdate?.(this.lobby);
      this.cb.onStatus?.(`ONLINE • Room ${this.roomCode}`);
    });

    this.peer.on('connection', (conn) => {
      this.handleHostIncomingConn(conn);
    });

    this.peer.on('error', (err) => {
      this.cb.onError?.(`Koneksi error: ${err.type || err.message}`);
    });
  }

  joinRoom(code, playerName, elementId = 'water') {
    this.destroy();
    this.isHost = false;
    this.roomCode = code.trim().toUpperCase();
    const hostPeerId = `${ROOM_PREFIX}${this.roomCode}`;

    this.cb.onStatus?.(`Masuk ke room ${this.roomCode}...`);
    this.peer = new Peer(undefined, { config: ICE_CONFIG });

    this.peer.on('open', (id) => {
      this.localId = id;
      const conn = this.peer.connect(hostPeerId, { reliable: true });
      this.hostConn = conn;

      conn.on('open', () => {
        this.updateUrlRoom(this.roomCode);
        conn.send({
          type: 'join',
          name: playerName || 'Player',
          elementId
        });
        this.cb.onStatus?.(`ONLINE • Terhubung ke ${this.roomCode}`);
      });

      conn.on('data', (data) => {
        this.handleGuestMessage(data);
      });

      conn.on('close', () => {
        this.cb.onError?.('Host menutup room atau terputus.');
      });

      conn.on('error', (err) => {
        this.cb.onError?.(`Gagal terhubung: ${err.message}`);
      });
    });

    this.peer.on('error', (err) => {
      this.cb.onError?.(`Room tidak ditemukan / error: ${err.type || err.message}`);
    });
  }

  updateUrlRoom(code) {
    try {
      const url = new URL(window.location.href);
      if (code) url.searchParams.set('room', code);
      else url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    } catch {}
  }

  handleHostIncomingConn(conn) {
    conn.on('open', () => {
      this.connections.set(conn.peer, conn);
    });

    conn.on('data', (data) => {
      if (!data || !data.type) return;

      if (data.type === 'join') {
        const maxPlayers = this.lobby.mode === '1v1' ? 2 : 4;
        if (this.lobby.players.length >= maxPlayers) {
          conn.send({ type: 'rejected', reason: `Room penuh (${maxPlayers}/${maxPlayers})` });
          setTimeout(() => conn.close(), 200);
          return;
        }
        const countA = this.lobby.players.filter((p) => p.team === 'A').length;
        const countB = this.lobby.players.filter((p) => p.team === 'B').length;
        const assignedTeam = countB <= countA ? 'B' : 'A';

        this.lobby.players.push({
          id: conn.peer,
          name: (data.name || 'Player').slice(0, 14),
          team: assignedTeam,
          elementId: data.elementId || 'water',
          ready: false,
          isHost: false
        });
        this.broadcastLobby();
      } else if (data.type === 'profile') {
        const p = this.lobby.players.find((x) => x.id === conn.peer);
        if (p) {
          if (data.elementId) p.elementId = data.elementId;
          if (data.team === 'A' || data.team === 'B') p.team = data.team;
          if (typeof data.ready === 'boolean') p.ready = data.ready;
          this.broadcastLobby();
        }
      } else if (data.type === 'input') {
        this.cb.onRemoteInput?.(conn.peer, data);
      }
    });

    conn.on('close', () => {
      this.connections.delete(conn.peer);
      this.lobby.players = this.lobby.players.filter((p) => p.id !== conn.peer);
      this.broadcastLobby();
      this.cb.onPlayerLeft?.(conn.peer);
    });
  }

  handleGuestMessage(data) {
    if (!data || !data.type) return;
    if (data.type === 'rejected') {
      this.cb.onError?.(data.reason || 'Ditolak masuk room.');
      this.destroy();
    } else if (data.type === 'lobby') {
      this.lobby = data.lobby;
      this.cb.onLobbyUpdate?.(this.lobby);
    } else if (data.type === 'start_match') {
      this.cb.onMatchStart?.(data.roster, data.mode);
    } else if (data.type === 'state') {
      this.cb.onStateSnapshot?.(data);
    } else if (data.type === 'fx') {
      this.cb.onRemoteFx?.(data.event);
    } else if (data.type === 'match_end') {
      this.cb.onMatchEnd?.(data.winnerTeam);
    } else if (data.type === 'back_to_lobby') {
      this.cb.onBackToLobby?.();
    }
  }

  // Host actions
  setMode(mode) {
    if (!this.isHost) return;
    this.lobby.mode = mode;
    if (mode === '1v1' && this.lobby.players.length > 2) {
      this.lobby.players = this.lobby.players.slice(0, 2);
    }
    this.broadcastLobby();
  }

  updateLocalProfile({ elementId, team, ready }) {
    if (this.isHost) {
      const p = this.lobby.players.find((x) => x.id === this.localId);
      if (p) {
        if (elementId) p.elementId = elementId;
        if (team === 'A' || team === 'B') p.team = team;
        if (typeof ready === 'boolean') p.ready = ready;
        this.broadcastLobby();
      }
    } else if (this.hostConn && this.hostConn.open) {
      this.hostConn.send({ type: 'profile', elementId, team, ready });
    }
  }

  broadcastLobby() {
    this.cb.onLobbyUpdate?.(this.lobby);
    this.broadcast({ type: 'lobby', lobby: this.lobby });
  }

  broadcast(payload) {
    if (!this.isHost) return;
    for (const conn of this.connections.values()) {
      if (conn.open) {
        conn.send(payload);
      }
    }
  }

  sendGuestInput(payload) {
    if (!this.isHost && this.hostConn && this.hostConn.open) {
      this.hostConn.send(payload);
    }
  }
}
