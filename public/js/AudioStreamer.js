'use strict';

const BUFFER_LENGTH = 2048;

class TextMessage {
  static createMessage(type, message, userId, name) {
    if (!['connection', 'message', 'heartbeat'].includes(type)) {
      throw new Error('Message type is unknown');
    }
    return JSON.stringify({
      user_id: userId,
      name: name,
      type: type,
      message: message || '',
    });
  }

  static parseMessage(msg) {
    try {
      return JSON.parse(msg);
    } catch (e) {
      throw new Error('Failed to parse message: ' + e.message);
    }
  }
}

class AttendeeManager {
  constructor() {
    this.userId = null;
    this.name = '';
    this.attendees = [];
  }

  setUserId(userId) {
    this.userId = userId;
  }

  getUserId() {
    return this.userId;
  }

  setName(name) {
    this.name = name;
  }

  getName() {
    return this.name;
  }

  setAttendees(attendees) {
    this.attendees = attendees;
  }

  getAttendees() {
    return this.attendees;
  }
}

class AudioSource {
  constructor(bufferLength = BUFFER_LENGTH) {
    this.bufferLength = bufferLength;
    this.buffer = [[], []];
    this.js = audioContext.createScriptProcessor(this.bufferLength, 2, 2);
    this.js.onaudioprocess = this.onaudioprocess.bind(this);
    this.socket = null;
    this.getBufferCallback = null;
  }

  onaudioprocess(event) {
    if (typeof this.getBufferCallback === 'function') {
      this.getBufferCallback();
    }

    const buffers = [];
    for (let ch = 0; ch < this.buffer.length; ch++) {
      buffers.push(this.buffer[ch].shift() || new Float32Array(this.bufferLength));
    }

    if (this.socket) {
      const packed = this.packAudioData({
        user_id: this.attendeeManager?.getUserId(),
        ch_num: buffers.length,
        buffer_length: this.bufferLength,
        buffer_array: buffers,
      });
      this.socket.send(packed);
    }

    for (let ch = 0; ch < buffers.length; ch++) {
      event.outputBuffer.getChannelData(ch).set(buffers[ch]);
    }
  }

  packAudioData(data) {
    const { user_id, ch_num, buffer_length, buffer_array } = data;
    const totalLength = 4 + 4 + 4 + (ch_num * buffer_length * 4);
    const buffer = new ArrayBuffer(totalLength);
    const view = new DataView(buffer);

    let offset = 0;
    view.setInt32(offset, user_id, true); offset += 4;
    view.setInt32(offset, ch_num, true); offset += 4;
    view.setInt32(offset, buffer_length, true); offset += 4;

    for (let ch = 0; ch < ch_num; ch++) {
      for (let i = 0; i < buffer_length; i++) {
        view.setFloat32(offset, buffer_array[ch][i], true);
        offset += 4;
      }
    }

    return buffer;
  }

  connect(destination) {
    this.js.connect(destination);
  }

  disconnect() {
    this.js.disconnect();
  }

  connectSocket(socket) {
    this.socket = socket;
  }

  setAttendeeManager(manager) {
    this.attendeeManager = manager;
  }

  setBuffer(buffer) {
    for (let ch = 0; ch < buffer.length; ch++) {
      this.buffer[ch].push(buffer[ch]);
    }
  }
}

class InputSource {
  constructor(stream, bufferLength = BUFFER_LENGTH) {
    this.stream = stream;
    this.bufferLength = bufferLength;
    this.media = audioContext.createMediaStreamSource(stream);
    this.js = audioContext.createScriptProcessor(this.bufferLength, 2, 2);
    this.js.onaudioprocess = this.onaudioprocess.bind(this);
    this.media.connect(this.js);
    this.socket = null;
    this.attendeeManager = null;
  }

  onaudioprocess(event) {
    const buffers = [];
    for (let i = 0; i < event.inputBuffer.numberOfChannels; i++) {
      buffers[i] = event.inputBuffer.getChannelData(i);
    }

    if (this.socket) {
      const packed = this.packAudioData({
        user_id: this.attendeeManager?.getUserId(),
        ch_num: buffers.length,
        buffer_length: this.bufferLength,
        buffer_array: buffers,
      });
      this.socket.send(packed);
    }
  }

  packAudioData(data) {
    const { user_id, ch_num, buffer_length, buffer_array } = data;
    const totalLength = 4 + 4 + 4 + (ch_num * buffer_length * 4);
    const buffer = new ArrayBuffer(totalLength);
    const view = new DataView(buffer);

    let offset = 0;
    view.setInt32(offset, user_id, true); offset += 4;
    view.setInt32(offset, ch_num, true); offset += 4;
    view.setInt32(offset, buffer_length, true); offset += 4;

    for (let ch = 0; ch < ch_num; ch++) {
      for (let i = 0; i < buffer_length; i++) {
        view.setFloat32(offset, buffer_array[ch][i], true);
        offset += 4;
      }
    }

    return buffer;
  }

  connect(destination) {
    this.js.connect(destination);
  }

  disconnect() {
    if (this.stream.getTracks) {
      this.stream.getTracks().forEach(track => track.stop());
    }
    this.js.disconnect();
  }

  connectSocket(socket) {
    this.socket = socket;
  }

  setAttendeeManager(manager) {
    this.attendeeManager = manager;
  }
}

class AudioPlayer {
  constructor(source, destination, onPlayEnd) {
    this.source = source;
    this.onPlayEnd = onPlayEnd;
    this.destination = destination;
    this.isPlaying = false;
    this.buffer = [[], []];
    this.sound = [];
  }

  listen() {
    this.source.connect(this.destination);
  }

  play() {
    for (let ch = 0; ch < this.sound.length; ch++) {
      for (let i = 0; i < this.sound[ch].length; i++) {
        this.buffer[ch].push(this.sound[ch][i]);
      }
    }
    this.source.connect(this.destination);
    this.isPlaying = true;
  }

  stop() {
    this.source.disconnect();
    this.isPlaying = false;
  }

  setBuffer(buffer) {
    this.sound = buffer;
    this.source.getBufferCallback = this.getBuffer.bind(this);
  }

  getBuffer() {
    const buffer = [];
    for (let ch = 0; ch < this.buffer.length; ch++) {
      buffer[ch] = this.buffer[ch].shift();
    }
    this.source.setBuffer(buffer);
    if (this.buffer[0].length === 0) {
      this.onPlayEnd();
    }
  }
}

class AudioStreamer {
  constructor(host, callback) {
    this.host = host;
    this.attendeeManager = new AttendeeManager();
    this.listenerBuffer = [[], []];
    this.buffer = [];
    this.source = null;
    this.audioReady = false;
    this.onctrlmsg = null;
    this.onMessage = null;
    this.heartbeat = null;
    this.audioPlayer = null;
    this.audioListener = null;

    this.websocket = new WebSocket(`${host}/socket`);
    this.websocket.binaryType = 'arraybuffer';

    this.websocket.onopen = () => {
      if (typeof callback === 'function') {
        callback();
      }
      this.heartbeat = setInterval(() => this.sendHeartBeat(), 30 * 1000);
    };

    this.websocket.onmessage = (event) => {
      try {
        if (typeof event.data === 'string') {
          const msg = TextMessage.parseMessage(event.data);
          if (msg.type === 'connected') {
            this.attendeeManager.setUserId(msg.user_id);
            return;
          }
          if (msg.type === 'connection') {
            this.attendeeManager.setAttendees(msg.message);
          }
          this.onMessage?.(msg);
        } else {
          const msg = this.unpackAudioData(event.data);
          if (msg.user_id === this.attendeeManager.getUserId()) return;

          const buffers = [];
          for (let ch = 0; ch < msg.ch_num; ch++) {
            buffers[ch] = msg.buffer_array[ch];
          }
          this.audioListener.source.setBuffer(buffers);
        }
      } catch (e) {
        console.error('Error processing message:', e);
      }
    };

    this.websocket.onclose = () => {
      clearInterval(this.heartbeat);
    };

    this.websocket.onerror = (error) => {
      console.log('Connection error:', error);
    };

    // Audio setup
    this.audioMerger = audioContext.createChannelMerger();
    const listenerSource = new AudioSource(BUFFER_LENGTH);
    listenerSource.setAttendeeManager(this.attendeeManager);
    this.audioListener = new AudioPlayer(listenerSource, this.audioMerger);
    this.audioListener.listen();

    const elem = document.getElementById('visualizer');
    this.visualizer = new SpectrumVisualizer(audioContext, { elem });
    this.visualizer.connect(this.audioMerger, audioContext.destination);
  }

  unpackAudioData(data) {
    const view = new DataView(data);
    let offset = 0;

    const user_id = view.getInt32(offset, true); offset += 4;
    const ch_num = view.getInt32(offset, true); offset += 4;
    const buffer_length = view.getInt32(offset, true); offset += 4;

    const buffer_array = [];
    for (let ch = 0; ch < ch_num; ch++) {
      const channelData = new Float32Array(buffer_length);
      for (let i = 0; i < buffer_length; i++) {
        channelData[i] = view.getFloat32(offset, true);
        offset += 4;
      }
      buffer_array.push(channelData);
    }

    return { user_id, ch_num, buffer_length, buffer_array };
  }

  nameSelf(name) {
    this.attendeeManager.setName(name);
    const msg = TextMessage.createMessage(
      'connection',
      null,
      this.attendeeManager.getUserId(),
      name
    );
    this.websocket.send(msg);
  }

  sendText(text) {
    const msg = TextMessage.createMessage(
      'message',
      text,
      this.attendeeManager.getUserId(),
      this.attendeeManager.getName()
    );
    this.websocket.send(msg);
  }

  sendHeartBeat() {
    const msg = TextMessage.createMessage(
      'heartbeat',
      null,
      this.attendeeManager.getUserId(),
      this.attendeeManager.getName()
    );
    this.websocket.send(msg);
  }

  connectPlayer(stream, callback, onPlayEnd) {
    if (this.audioPlayer) this.audioPlayer.stop();
    this.visualizer.disconnect();
    this.audioReady = true;

    this.source = new InputSource(stream, BUFFER_LENGTH);
    this.source.connectSocket(this.websocket);
    this.source.setAttendeeManager(this.attendeeManager);
    this.audioPlayer = new AudioPlayer(this.source, this.audioMerger, onPlayEnd);
    this.visualizer.connect(this.audioMerger, audioContext.destination);
    this.audioPlayer.play();
    callback();
  }

  updatePlayer(file, callback, onPlayEnd) {
    if (!file.type.startsWith('audio/')) {
      throw new Error('This is not an audio file');
    }

    if (this.audioPlayer) this.audioPlayer.stop();
    this.visualizer.disconnect();
    this.audioReady = false;

    this.source = new AudioSource(BUFFER_LENGTH);
    this.source.connectSocket(this.websocket);
    this.source.setAttendeeManager(this.attendeeManager);
    this.audioPlayer = new AudioPlayer(this.source, this.audioMerger, onPlayEnd);

    const reader = new FileReader();
    reader.onload = (e) => {
      audioContext.decodeAudioData(e.target.result).then((buffer) => {
        const buffers = [];
        for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
          buffers[ch] = [];
          for (let i = 0; i < buffer.length; i++) {
            const index = ~~(i / BUFFER_LENGTH);
            const offset = i % BUFFER_LENGTH;
            if (offset === 0) buffers[ch][index] = new Float32Array(BUFFER_LENGTH);
            buffers[ch][index][offset] = buffer.getChannelData(ch)[i];
          }
        }
        this.audioPlayer.setBuffer(buffers);
        this.audioReady = true;
        this.visualizer.connect(this.audioMerger, audioContext.destination);
        callback();
      }).catch((error) => {
        console.error('Failed to decode audio:', error);
      });
    };
    reader.readAsArrayBuffer(file);
  }

  play() {
    this.websocket.send(JSON.stringify({
      user_id: this.attendeeManager.getUserId(),
      name: this.attendeeManager.getName(),
      type: 'start_music',
    }));
    this.audioPlayer.play();
  }

  stop() {
    if (this.audioPlayer) this.audioPlayer.stop();
  }

  disconnect() {
    if (this.websocket.readyState === WebSocket.OPEN) {
      this.stop();
      this.audioListener?.stop();
      this.websocket.close();
      clearInterval(this.heartbeat);
      console.debug('Socket disconnected.');
    }
  }
}