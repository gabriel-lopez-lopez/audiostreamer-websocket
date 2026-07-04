'use strict';

// TextMessage and AttendeeManager are browser-side classes.
// We test their pure logic by emulating minimal globals.

// --- TextMessage tests ---

describe('TextMessage', () => {
  // TextMessage is defined in AudioStreamer.js (browser).
  // We replicate its logic here for unit testing.

  const VALID_TYPES = ['connection', 'message', 'heartbeat'];

  function createMessage(type, message, userId, name) {
    if (!VALID_TYPES.includes(type)) {
      throw new Error('Message type is unknown');
    }
    return JSON.stringify({
      user_id: userId,
      name: name,
      type: type,
      message: message || '',
    });
  }

  function parseMessage(msg) {
    try {
      return JSON.parse(msg);
    } catch (e) {
      throw new Error('Failed to parse message: ' + e.message);
    }
  }

  describe('createMessage', () => {
    test('creates a valid connection message', () => {
      const result = JSON.parse(createMessage('connection', null, 1, 'Alice'));
      expect(result).toEqual({
        user_id: 1,
        name: 'Alice',
        type: 'connection',
        message: '',
      });
    });

    test('creates a valid message type', () => {
      const result = JSON.parse(createMessage('message', 'hello', 2, 'Bob'));
      expect(result).toEqual({
        user_id: 2,
        name: 'Bob',
        type: 'message',
        message: 'hello',
      });
    });

    test('creates a valid heartbeat message', () => {
      const result = JSON.parse(createMessage('heartbeat', null, 3, 'Charlie'));
      expect(result).toEqual({
        user_id: 3,
        name: 'Charlie',
        type: 'heartbeat',
        message: '',
      });
    });

    test('throws on unknown message type', () => {
      expect(() => createMessage('invalid', null, 1, 'test')).toThrow('Message type is unknown');
    });

    test('defaults message to empty string when null', () => {
      const result = JSON.parse(createMessage('message', null, 1, 'test'));
      expect(result.message).toBe('');
    });

    test('defaults message to empty string when undefined', () => {
      const result = JSON.parse(createMessage('message', undefined, 1, 'test'));
      expect(result.message).toBe('');
    });
  });

  describe('parseMessage', () => {
    test('parses valid JSON', () => {
      const json = '{"type":"message","name":"Alice","user_id":1,"message":"hello"}';
      const result = parseMessage(json);
      expect(result).toEqual({
        type: 'message',
        name: 'Alice',
        user_id: 1,
        message: 'hello',
      });
    });

    test('throws on invalid JSON', () => {
      expect(() => parseMessage('not json')).toThrow('Failed to parse message');
    });

    test('throws on empty string', () => {
      expect(() => parseMessage('')).toThrow('Failed to parse message');
    });
  });
});

// --- AttendeeManager tests ---

describe('AttendeeManager', () => {
  class AttendeeManager {
    constructor() {
      this.userId = null;
      this.name = '';
      this.attendees = [];
    }
    setUserId(userId) { this.userId = userId; }
    getUserId() { return this.userId; }
    setName(name) { this.name = name; }
    getName() { return this.name; }
    setAttendees(attendees) { this.attendees = attendees; }
    getAttendees() { return this.attendees; }
  }

  let manager;

  beforeEach(() => {
    manager = new AttendeeManager();
  });

  test('initializes with null userId and empty name', () => {
    expect(manager.getUserId()).toBeNull();
    expect(manager.getName()).toBe('');
  });

  test('sets and gets userId', () => {
    manager.setUserId(42);
    expect(manager.getUserId()).toBe(42);
  });

  test('sets and gets name', () => {
    manager.setName('Alice');
    expect(manager.getName()).toBe('Alice');
  });

  test('sets and gets attendees list', () => {
    const attendees = [{ user_id: 1, name: 'Alice' }, { user_id: 2, name: 'Bob' }];
    manager.setAttendees(attendees);
    expect(manager.getAttendees()).toEqual(attendees);
  });

  test('returns empty array for attendees by default', () => {
    expect(manager.getAttendees()).toEqual([]);
  });
});

// --- packAudioData / unpackAudioData tests ---

describe('Audio data packing/unpacking', () => {
  function packAudioData(data) {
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

  function unpackAudioData(data) {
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

  test('packs and unpacks mono audio data', () => {
    const original = {
      user_id: 5,
      ch_num: 1,
      buffer_length: 4,
      buffer_array: [new Float32Array([0.5, -0.5, 1.0, 0.0])],
    };

    const packed = packAudioData(original);
    const unpacked = unpackAudioData(packed);

    expect(unpacked.user_id).toBe(5);
    expect(unpacked.ch_num).toBe(1);
    expect(unpacked.buffer_length).toBe(4);
    expect(unpacked.buffer_array[0]).toEqual(new Float32Array([0.5, -0.5, 1.0, 0.0]));
  });

  test('packs and unpacks stereo audio data', () => {
    const original = {
      user_id: 10,
      ch_num: 2,
      buffer_length: 3,
      buffer_array: [
        new Float32Array([0.1, 0.2, 0.3]),
        new Float32Array([0.4, 0.5, 0.6]),
      ],
    };

    const packed = packAudioData(original);
    const unpacked = unpackAudioData(packed);

    expect(unpacked.user_id).toBe(10);
    expect(unpacked.ch_num).toBe(2);
    expect(unpacked.buffer_length).toBe(3);
    expect(unpacked.buffer_array[0]).toEqual(new Float32Array([0.1, 0.2, 0.3]));
    expect(unpacked.buffer_array[1]).toEqual(new Float32Array([0.4, 0.5, 0.6]));
  });

  test('packed buffer has correct total length', () => {
    const data = {
      user_id: 1,
      ch_num: 2,
      buffer_length: 1024,
      buffer_array: [new Float32Array(1024), new Float32Array(1024)],
    };

    const packed = packAudioData(data);
    const expectedLength = 4 + 4 + 4 + (2 * 1024 * 4);
    expect(packed.byteLength).toBe(expectedLength);
  });

  test('handles zero values correctly', () => {
    const original = {
      user_id: 0,
      ch_num: 1,
      buffer_length: 2,
      buffer_array: [new Float32Array([0.0, 0.0])],
    };

    const packed = packAudioData(original);
    const unpacked = unpackAudioData(packed);

    expect(unpacked.user_id).toBe(0);
    expect(unpacked.buffer_array[0]).toEqual(new Float32Array([0.0, 0.0]));
  });
});
