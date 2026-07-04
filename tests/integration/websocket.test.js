'use strict';

const http = require('http');
const WebSocket = require('ws');
const { createApp } = require('../../app');

let server;
let port;
const clients = [];

function createServer() {
  return new Promise((resolve) => {
    const app = createApp();
    server = http.createServer(app);

    const { WebSocketServer } = require('ws');
    const sessions = [];
    let userIdCounter = 0;

    const getUsersList = () => {
      return sessions.map(({ user_id, name }) => ({ user_id, name }));
    };

    const wss = new WebSocketServer({ server, path: '/socket' });

    wss.on('connection', (ws) => {
      let userName = '';
      let currentUserId = userIdCounter++;

      ws.on('message', (data, isBinary) => {
        if (isBinary) {
          for (const session of sessions) {
            if (session.socket === ws) continue;
            session.socket.send(data, { binary: true });
          }
        } else {
          let msg;
          try {
            msg = JSON.parse(data.toString());
          } catch (e) {
            return;
          }

          const res = { type: msg.type };

          switch (msg.type) {
            case 'message':
              res.name = userName;
              res.user_id = currentUserId;
              res.message = msg.message;
              break;

            case 'connection':
              userName = msg.name;
              const user = {
                name: userName || 'No Name',
                user_id: currentUserId,
                socket: ws,
              };
              ws.send(JSON.stringify({
                user_id: user.user_id,
                name: user.name,
                type: 'connected',
              }));
              sessions.push(user);
              res.name = user.name;
              res.user_id = user.user_id;
              res.message = getUsersList();
              break;

            case 'start_music':
              res.name = msg.name;
              res.user_id = msg.user_id;
              res.message = msg.message || '';
              break;

            case 'heartbeat':
              return;

            default:
              return;
          }

          const message = JSON.stringify(res);
          for (const session of sessions) {
            session.socket.send(message);
          }
        }
      });

      ws.on('close', () => {
        const index = sessions.findIndex(s => s.socket === ws);
        if (index !== -1) {
          sessions.splice(index, 1);
          if (sessions.length === 0) userIdCounter = 0;
        }

        const notification = JSON.stringify({
          user_id: currentUserId,
          name: userName,
          type: 'connection',
          message: getUsersList(),
        });
        for (const session of sessions) {
          session.socket.send(notification);
        }
      });
    });

    server.listen(0, () => {
      port = server.address().port;
      resolve({ server, port, wss });
    });
  });
}

function connectClient() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/socket`);
    ws.binaryType = 'arraybuffer';
    const messages = [];

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        messages.push(msg);
      } catch (e) {
        // binary data, ignore
      }
    });

    ws.on('open', () => resolve({ ws, messages }));
    ws.on('error', reject);
  });
}

async function registerClient(ws, name) {
  ws.send(JSON.stringify({ type: 'connection', name }));
  await new Promise(r => setTimeout(r, 100));
}

function cleanup() {
  for (const client of clients) {
    if (client.ws && client.ws.readyState !== WebSocket.CLOSED) {
      client.ws.removeAllListeners();
      client.ws.close();
    }
  }
  clients.length = 0;
  return new Promise((resolve) => {
    if (server) {
      server.close(() => resolve());
    } else {
      resolve();
    }
  });
}

describe('WebSocket Integration', () => {
  beforeEach(async () => {
    await createServer();
  });

  afterEach(async () => {
    await cleanup();
  });

  describe('Connection', () => {
    test('client can connect to WebSocket server', async () => {
      const { ws } = await connectClient();
      clients.push({ ws });
      expect(ws.readyState).toBe(WebSocket.OPEN);
    });

    test('server sends connected message after registration', async () => {
      const { ws, messages } = await connectClient();
      clients.push({ ws });

      await registerClient(ws, 'Alice');

      const connected = messages.find(m => m.type === 'connected');
      expect(connected).toBeDefined();
      expect(connected.user_id).toBeDefined();
      expect(typeof connected.user_id).toBe('number');
    });
  });

  describe('User registration', () => {
    test('server broadcasts user list after connection message', async () => {
      const { ws, messages } = await connectClient();
      clients.push({ ws });

      await registerClient(ws, 'Alice');

      const connectionMsg = messages.find(m => m.type === 'connection');
      expect(connectionMsg).toBeDefined();
      expect(connectionMsg.message).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Alice' }),
        ])
      );
    });

    test('multiple clients can register', async () => {
      const { ws: ws1, messages: msgs1 } = await connectClient();
      const { ws: ws2, messages: msgs2 } = await connectClient();
      clients.push({ ws: ws1 }, { ws: ws2 });

      await registerClient(ws1, 'Alice');
      await registerClient(ws2, 'Bob');

      const connectionMsgs1 = msgs1.filter(m => m.type === 'connection');
      const lastMsg1 = connectionMsgs1[connectionMsgs1.length - 1];
      expect(lastMsg1.message).toHaveLength(2);
    });

    test('default name is No Name when empty', async () => {
      const { ws, messages } = await connectClient();
      clients.push({ ws });

      await registerClient(ws, '');

      const connected = messages.find(m => m.type === 'connected');
      expect(connected.name).toBe('No Name');
    });
  });

  describe('Messaging', () => {
    test('broadcasts text messages to all clients', async () => {
      const { ws: ws1, messages: msgs1 } = await connectClient();
      const { ws: ws2, messages: msgs2 } = await connectClient();
      clients.push({ ws: ws1 }, { ws: ws2 });

      await registerClient(ws1, 'Alice');
      await registerClient(ws2, 'Bob');

      ws1.send(JSON.stringify({ type: 'message', message: 'Hello everyone!' }));
      await new Promise(r => setTimeout(r, 100));

      const msg1 = msgs1.find(m => m.type === 'message');
      expect(msg1).toBeDefined();
      expect(msg1.message).toBe('Hello everyone!');

      const msg2 = msgs2.find(m => m.type === 'message');
      expect(msg2).toBeDefined();
      expect(msg2.message).toBe('Hello everyone!');
    });

    test('message includes sender name', async () => {
      const { ws: ws1, messages: msgs1 } = await connectClient();
      const { ws: ws2 } = await connectClient();
      clients.push({ ws: ws1 }, { ws: ws2 });

      await registerClient(ws1, 'Alice');
      await registerClient(ws2, 'Bob');

      ws1.send(JSON.stringify({ type: 'message', message: 'Hi Bob!' }));
      await new Promise(r => setTimeout(r, 100));

      const msg = msgs1.find(m => m.type === 'message');
      expect(msg.name).toBe('Alice');
    });
  });

  describe('Binary audio data', () => {
    test('broadcasts binary data to other clients', async () => {
      const { ws: ws1 } = await connectClient();
      const { ws: ws2 } = await connectClient();
      clients.push({ ws: ws1 }, { ws: ws2 });

      await registerClient(ws1, 'Alice');
      await registerClient(ws2, 'Bob');

      const audioData = new ArrayBuffer(16);
      const view = new DataView(audioData);
      view.setInt32(0, 1, true);
      view.setInt32(4, 1, true);
      view.setInt32(8, 1, true);
      view.setFloat32(12, 0.5, true);

      const binaryPromise = new Promise((resolve) => {
        ws2.on('message', function handler(data) {
          if (data instanceof ArrayBuffer) {
            ws2.removeListener('message', handler);
            resolve(data);
          }
        });
      });

      ws1.send(audioData);

      const received = await binaryPromise;
      expect(received).toBeInstanceOf(ArrayBuffer);
      expect(received.byteLength).toBe(16);
    });
  });

  describe('Disconnection', () => {
    test('removes user from sessions on disconnect', async () => {
      const { ws: ws1, messages: msgs1 } = await connectClient();
      const { ws: ws2 } = await connectClient();
      clients.push({ ws: ws1 });

      await registerClient(ws1, 'Alice');
      await registerClient(ws2, 'Bob');

      const disconnectPromise = new Promise((resolve) => {
        const handler = (data) => {
          const msg = JSON.parse(data.toString());
          if (msg.type === 'connection' && msg.name === 'Bob') {
            ws1.removeListener('message', handler);
            resolve(msg);
          }
        };
        ws1.on('message', handler);
      });

      ws2.close();
      const notification = await disconnectPromise;
      expect(notification.type).toBe('connection');
      expect(notification.name).toBe('Bob');
      expect(notification.message).toHaveLength(1);
    });

    test('userIdCounter resets when all clients disconnect', async () => {
      const { ws: ws1 } = await connectClient();
      clients.push({ ws: ws1 });

      await registerClient(ws1, 'Alice');
      ws1.close();
      await new Promise(r => setTimeout(r, 100));

      const { ws: ws2, messages: msgs2 } = await connectClient();
      clients.push({ ws: ws2 });

      await registerClient(ws2, 'Bob');
      const connected = msgs2.find(m => m.type === 'connected');
      expect(connected.user_id).toBe(0);
    });
  });

  describe('Heartbeat', () => {
    test('server accepts heartbeat messages without error', async () => {
      const { ws } = await connectClient();
      clients.push({ ws });

      await registerClient(ws, 'Alice');

      ws.send(JSON.stringify({ type: 'heartbeat' }));
      await new Promise(r => setTimeout(r, 100));
      expect(ws.readyState).toBe(WebSocket.OPEN);
    });
  });

  describe('Invalid messages', () => {
    test('server ignores invalid JSON', async () => {
      const { ws } = await connectClient();
      clients.push({ ws });

      ws.send('invalid json {{{');
      await new Promise(r => setTimeout(r, 100));
      expect(ws.readyState).toBe(WebSocket.OPEN);
    });

    test('server ignores unknown message types', async () => {
      const { ws } = await connectClient();
      clients.push({ ws });

      await registerClient(ws, 'Alice');

      ws.send(JSON.stringify({ type: 'unknown_type' }));
      await new Promise(r => setTimeout(r, 100));
      expect(ws.readyState).toBe(WebSocket.OPEN);
    });
  });

  describe('Start music', () => {
    test('broadcasts start_music message to all clients', async () => {
      const { ws: ws1, messages: msgs1 } = await connectClient();
      const { ws: ws2, messages: msgs2 } = await connectClient();
      clients.push({ ws: ws1 }, { ws: ws2 });

      await registerClient(ws1, 'Alice');
      await registerClient(ws2, 'Bob');

      ws1.send(JSON.stringify({ type: 'start_music', name: 'Alice', user_id: 0 }));
      await new Promise(r => setTimeout(r, 100));

      const startMsg1 = msgs1.find(m => m.type === 'start_music');
      expect(startMsg1).toBeDefined();
      expect(startMsg1.name).toBe('Alice');

      const startMsg2 = msgs2.find(m => m.type === 'start_music');
      expect(startMsg2).toBeDefined();
    });
  });
});
