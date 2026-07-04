'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const path = require('path');

function createApp() {
  const app = express();

  // Security middleware
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "localhost:35729"],
        styleSrc: ["'self'", "'unsafe-inline'", "cdn.jsdelivr.net"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'", "ws:", "wss:", "localhost:35729", "cdn.jsdelivr.net"],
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

  // Routes
  app.get('/', (req, res) => {
    res.render('index', { title: 'Audio Stream Experiment' });
  });

  // Error handling
  app.use((err, req, res, next) => {
    console.error(err.stack);
    if (process.env.NODE_ENV === 'production') {
      res.status(500).json({ error: 'Internal Server Error' });
    } else {
      res.status(500).json({ error: err.message });
    }
  });

  return app;
}

module.exports = { createApp };
