'use strict';

const WS_HOST = window.location.href.replace(/(http|https)(:\/\/.*)\//, 'ws$2');

const audioContext = new (window.AudioContext || window.webkitAudioContext)();

class AudioStreamerApp {
  constructor() {
    this.websocketStarted = false;
    this.inputStarted = false;
    this.audioLoaded = false;
    this.sourceConnected = false;
    this.streamer = null;
    this.name = '';
    this.attendees = [];
    this.messages = [];
    this.notification = '';
    this.notificationType = 'info';
    this.mode = 'file';
    this.playing = false;
    this.loading = false;

    this.initElements();
    this.bindEvents();
    this.checkBrowserSupport();
  }

  initElements() {
    this.nameInput = document.getElementById('name');
    this.connectButton = document.getElementById('connect');
    this.attendeeTable = document.getElementById('attendee-list');
    this.modeSelect = document.getElementById('mode');
    this.playStopButton = document.getElementById('play_stop');
    this.connectMicButton = document.getElementById('connect_audio_input');
    this.visualizer = document.getElementById('visualizer');
    this.messageInput = document.getElementById('text');
    this.messageTable = document.getElementById('message-list');
    this.notificationDiv = document.getElementById('notification');
    this.playerDiv = document.getElementById('player');
  }

  bindEvents() {
    this.connectButton.addEventListener('click', () => this.toggleSession());
    this.playStopButton.addEventListener('click', () => this.playStop());
    this.connectMicButton.addEventListener('click', () => this.connectAudioInput());
    this.messageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.sendMessage();
        e.stopPropagation();
        e.preventDefault();
      }
    });

    this.playerDiv.addEventListener('dragenter', (e) => {
      if (this.mode === 'file' && this.websocketStarted) {
        this.playerDiv.style.backgroundColor = '#eee';
      }
    });

    this.playerDiv.addEventListener('dragleave', (e) => {
      if (this.mode === 'file' && this.websocketStarted) {
        this.playerDiv.style.backgroundColor = '';
      }
    });

    this.playerDiv.addEventListener('dragover', (e) => {
      if (this.mode === 'file' && this.websocketStarted) {
        this.playerDiv.style.backgroundColor = '#eee';
      }
      e.preventDefault();
    });

    this.playerDiv.addEventListener('drop', (e) => this.loadAudio(e));
  }

  checkBrowserSupport() {
    const errors = [];
    if (!window.WebSocket) {
      errors.push("Your browser doesn't support WebSocket.");
    }
    if (!audioContext) {
      errors.push("Your browser doesn't support Web Audio API.");
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      errors.push("Your browser doesn't support WebRTC.");
    }

    if (errors.length > 0) {
      this.showNotification(errors.join('<br>'), 'error', true);
      this.connectButton.disabled = true;
    } else {
      this.nameInput.disabled = false;
      this.connectButton.disabled = false;
    }
  }

  toggleSession() {
    if (this.websocketStarted) {
      this.streamer.disconnect();
      this.streamer = null;
      this.websocketStarted = false;
      this.connectButton.textContent = 'connect';
      this.connectButton.classList.remove('btn-danger');
      this.showNotification('You are disconnected', 'success');
    } else {
      this.inputStarted = false;
      this.audioLoaded = false;
      this.sourceConnected = false;
      this.name = this.nameInput.value || 'No Name';

      this.streamer = new AudioStreamer(WS_HOST, () => {
        this.streamer.onMessage = (msg) => this.onMessage(msg);
        this.streamer.nameSelf(this.name);
        this.websocketStarted = true;
        this.connectButton.textContent = 'disconnect';
        this.connectButton.classList.add('btn-danger');
        this.showNotification(`Welcome, ${this.name}!`, 'success');
        this.updateUI();
      });
    }
  }

  onMessage(msg) {
    switch (msg.type) {
      case 'connected':
        return;
      case 'connection':
        this.attendees = msg.message;
        this.updateAttendeesList();
        break;
      case 'message':
        this.messages.unshift(msg);
        this.updateMessagesList();
        break;
      case 'start_music':
        msg.message = 'Started playing audio';
        this.messages.unshift(msg);
        this.updateMessagesList();
        break;
      default:
        return;
    }
  }

  updateAttendeesList() {
    this.attendeeTable.innerHTML = this.attendees
      .map(a => `<tr><td>${this.escapeHtml(a.name)}</td></tr>`)
      .join('');
  }

  updateMessagesList() {
    this.messageTable.innerHTML = this.messages
      .map(m => `
        <tr>
          <td>${this.escapeHtml(m.name)}</td>
          <td class="${m.type === 'start_music' ? 'muted' : ''}">${this.escapeHtml(m.message)}</td>
        </tr>
      `)
      .join('');
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  updateUI() {
    this.connectButton.disabled = false;
    this.nameInput.disabled = this.websocketStarted;
    this.modeSelect.disabled = !this.websocketStarted;
    this.playStopButton.style.display = (this.websocketStarted && this.mode === 'file') ? 'inline-block' : 'none';
    this.connectMicButton.style.display = (this.websocketStarted && this.mode === 'mic') ? 'inline-block' : 'none';
  }

  sendMessage() {
    const message = this.messageInput.value;
    if (message.length > 0) {
      this.streamer.sendText(message);
      this.messageInput.value = '';
    }
  }

  showNotification(message, type = 'info', sticky = false) {
    this.notificationDiv.innerHTML = message;
    this.notificationDiv.className = `alert alert-${type}`;
    this.notificationDiv.style.display = 'block';

    if (!sticky) {
      setTimeout(() => {
        this.notificationDiv.style.display = 'none';
      }, 3000);
    }
  }

  loadAudio(e) {
    e.preventDefault();
    e.stopPropagation();

    if (this.mode === 'file' && this.websocketStarted) {
      const file = e.dataTransfer.files[0];
      this.loading = true;
      this.showNotification('Loading audio. Just a second...', 'info', true);

      this.streamer.updatePlayer(file, () => {
        this.showNotification('Audio loaded. Ready to play!', 'success');
        this.sourceConnected = true;
        this.audioLoaded = true;
        this.inputStarted = true;
        this.loading = false;
        this.updateUI();
      }, () => this.playStop());
    }
  }

  async connectAudioInput() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.inputConnected = true;
      this.streamer.connectPlayer(stream, () => {
        this.showNotification('Audio input started.', 'success');
        this.connectMicButton.textContent = 'Microphone connected';
        this.sourceConnected = true;
        this.playStopButton.textContent = 'Stop';
        this.updateUI();
      }, () => this.playStop());
    } catch (error) {
      this.connectMicButton.textContent = 'Connect microphone';
      this.sourceConnected = false;
      console.error('Error accessing microphone:', error);
    }
  }

  playStop() {
    if (this.playStopButton.textContent === 'Stop') {
      this.streamer.stop();
      this.playStopButton.textContent = 'Play';
    } else {
      this.streamer.play();
      this.playStopButton.textContent = 'Stop';
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.app = new AudioStreamerApp();
});