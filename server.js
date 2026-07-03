'use strict';

const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const path = require('path');

const app = express();
const server = http.createServer(app);

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'", "ws:", "wss:"],
    },
  },
}));

// CORS
app.use(cors());

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(limiter);

// View engine
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

// Body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static files
app.use(express.static(path.join(__dirname, 'public')));

// Development error handling
if (process.env.NODE_ENV === 'development') {
  app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({ error: err.message });
  });
}

// Production error handling
if (process.env.NODE_ENV === 'production') {
  app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({ error: 'Internal Server Error' });
  });
}

// Routes
app.get('/', (req, res) => {
  res.render('index', { title: 'Audio Stream Experiment' });
});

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
      // Broadcast binary audio data to all other clients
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

      // Broadcast to all clients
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

    // Notify remaining clients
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
server.listen(PORT, () => {
  console.log(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
});

module.exports = server;