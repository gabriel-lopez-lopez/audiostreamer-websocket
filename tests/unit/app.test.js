'use strict';

const request = require('supertest');
const { createApp } = require('../../app');

describe('Express App', () => {
  let app;

  beforeAll(() => {
    app = createApp();
  });

  describe('GET /', () => {
    test('returns 200 with HTML content', (done) => {
      request(app)
        .get('/')
        .expect(200)
        .expect('Content-Type', /html/)
        .end((err, res) => {
          if (err) return done(err);
          expect(res.text).toContain('Audio Stream Experiment');
          done();
        });
    });

    test('includes title in response', (done) => {
      request(app)
        .get('/')
        .expect(200)
        .end((err, res) => {
          if (err) return done(err);
          expect(res.text).toContain('<title>Audio Stream Experiment</title>');
          done();
        });
    });
  });

  describe('GET /nonexistent', () => {
    test('returns 404 for unknown routes', (done) => {
      request(app)
        .get('/nonexistent')
        .expect(404)
        .end(done);
    });
  });

  describe('Security headers', () => {
    test('sets Content-Security-Policy header', (done) => {
      request(app)
        .get('/')
        .expect(200)
        .end((err, res) => {
          if (err) return done(err);
          expect(res.headers['content-security-policy']).toBeDefined();
          done();
        });
    });

    test('sets X-Content-Type-Options header', (done) => {
      request(app)
        .get('/')
        .expect(200)
        .end((err, res) => {
          if (err) return done(err);
          expect(res.headers['x-content-type-options']).toBe('nosniff');
          done();
        });
    });
  });

  describe('Static files', () => {
    test('serves CSS files', (done) => {
      request(app)
        .get('/css/style.css')
        .expect(200)
        .expect('Content-Type', /css/)
        .end(done);
    });

    test('serves JS files', (done) => {
      request(app)
        .get('/js/controllers.js')
        .expect(200)
        .expect('Content-Type', /javascript/)
        .end(done);
    });
  });
});
