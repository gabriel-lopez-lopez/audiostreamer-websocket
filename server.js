'use strict';

const http = require('http');
const { WebSocketServer } = require('ws');
const path = require('path');
const { createApp } = require('./app');

const app = createApp();
const server = http.createServer(app);

// Livereload (dev only)
if (process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test') {
  const livereload = require('livereload');
  const connectLivereload = require('connect-livereload');

  const liveReloadServer = livereload.createServer();
  liveReloadServer.watch(path.join(__dirname, 'public'), path.join(__dirname, 'views'));

  app.use(connectLivereload({
    port: 35729,
  }));

  liveReloadServer.server.once('listening', () => {
    console.log('Livereload listening on port 35729');
  });
}

// WebSocket server
const sessions = [];
let userIdCounter = 0;

const getUsersList = () => {
  return sessions.map(({ user_id, name }) => ({ user_id, name }));
};

const wss = new WebSocketServer({ server, path: '/socket' });

wss.on('connection', (ws) => {
  let userName = '';
  let currentUserId = userIdCounter++;

  console.log('A user opened a connection.');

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
        console.log('Invalid JSON received:', e.message);
        return;
      }

      const res = { type: msg.type };

      switch (msg.type) {
        case 'message':
          console.log(`Received a message: "${msg.message}"`);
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
          console.log('Received heartbeat.');
          return;

        default:
          console.log('Received invalid message type:', msg.type);
          return;
      }

      const message = JSON.stringify(res);
      for (const session of sessions) {
        session.socket.send(message);
      }
    }
  });

  ws.on('close', () => {
    console.log(`${userName} closed the connection.`);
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

  ws.on('error', (error) => {
    console.log('Error on connection:', error.message);
  });
});

// Start server
const PORT = process.env.PORT || 3000;

if (process.env.NODE_ENV !== 'test') {
  server.listen(PORT, () => {
    console.log(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
  });
}

module.exports = { server, app, sessions, wss };
