'use strict';

class SpectrumVisualizer {
  static visualizers = [];
  static WIDTH = 500;
  static HEIGHT = 256;
  static requestAnimationFrame(callback) {
    return window.requestAnimationFrame(callback);
  }

  static analyse() {
    for (const visualizer of SpectrumVisualizer.visualizers) {
      if (!visualizer.analyser) {
        visualizer.disconnect();
        continue;
      }

      const freqByteData = new Uint8Array(visualizer.analyser.frequencyBinCount);
      visualizer.analyser.getByteFrequencyData(freqByteData);
      visualizer.draw(freqByteData);
    }
    SpectrumVisualizer.requestAnimationFrame(() => SpectrumVisualizer.analyse());
  }

  constructor(audioContext, params) {
    this.ac = audioContext;
    this.analyser = this.ac.createAnalyser();
    this.analyser.smoothingTimeConstant = params.smoothingTimeConstant || 0.3;

    let canvas;
    if (params.elem.querySelector('canvas')) {
      canvas = params.elem.querySelector('canvas');
    } else {
      canvas = document.createElement('canvas');
      params.elem.appendChild(canvas);
    }
    canvas.width = SpectrumVisualizer.WIDTH;
    canvas.height = SpectrumVisualizer.HEIGHT;
    this.cc = canvas.getContext('2d');
  }

  connect(source, destination) {
    SpectrumVisualizer.visualizers.push(this);
    source.connect(this.analyser);
    this.analyser.connect(destination);
  }

  disconnect() {
    this.analyser.disconnect();
    const index = SpectrumVisualizer.visualizers.indexOf(this);
    if (index !== -1) {
      SpectrumVisualizer.visualizers.splice(index, 1);
    }
  }

  draw(freq) {
    const length = freq.length;
    const { WIDTH, HEIGHT } = SpectrumVisualizer;

    this.cc.clearRect(0, 0, WIDTH, HEIGHT);
    this.cc.beginPath();

    for (let i = 0; i < WIDTH; i++) {
      const index = ~~(length / WIDTH * i);
      const value = ~~(HEIGHT - ((freq[index] || 0) / 256 * HEIGHT));
      if (i === 0) {
        this.cc.moveTo(0, value);
      }
      this.cc.lineTo(i + 1, value);
    }

    this.cc.stroke();
  }
}

// Start animation loop
SpectrumVisualizer.analyse();