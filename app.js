/* ==========================================================================
   tinySA ULTRA - Audio Analyzer Logic & Canvas Renderers
   ========================================================================== */

// --- Global Application State ---
const state = {
  // Web Audio Nodes
  audioCtx: null,
  analyser: null,
  sourceNode: null,
  stream: null,
  gainNode: null,        // Overall capture gain
  monitorNode: null,     // Pass-through to speakers
  fileAudioElement: null, // HTMLMediaElement for local files
  fileSourceNode: null,   // MediaElementAudioSourceNode
  fileAudioUrl: null,     // Blob URL for loaded file

  // Recording State
  isRecording: false,
  mediaRecorder: null,
  recordedChunks: [],
  recordingAudioDest: null,

  // Signal Generator Nodes
  genNode: null,         // OscillatorNode or AudioBufferSourceNode (noise)
  genGainNode: null,     // Volume level of generator
  isGenActive: false,

  // Signal Generator Sweep State
  isSweepActive: false,
  sweepStartFreq: 50,
  sweepEndFreq: 12000,
  sweepDuration: 8000,   // ms for one complete sweep
  sweepStartTime: null,
  sweepAnimationId: null,

  // Render Loop & Canvas
  renderActive: false,
  animationFrameId: null,
  spectrumCanvas: null,
  spectrumCtx: null,
  waterfallCanvas: null,
  waterfallCtx: null,
  waterfallOffscreenCanvas: null,
  waterfallOffscreenCtx: null,

  // Visualizer Data
  dataArray: null,
  maxHoldArray: null,

  // Interactive Marker
  marker: {
    active: false,
    x: 0,
    y: 0,
    freq: 0,
    db: -100,
    index: 0
  },

  // Active Capture Details
  activeSourceType: 'disconnected', // 'disconnected', 'tab', 'mic', 'generator'

  // tinySA System Settings
  settings: {
    fftSize: 2048,          // resolution bandwidth (RBW) controller
    scale: 'log',           // 'log' or 'linear'
    refLevel: -10,          // top line of spectrum graph in dB
    dbDiv: 10,              // dB per horizontal division grid
    minFreq: 20,            // visual range start (Hz)
    maxFreq: 20000,         // visual range stop (Hz)
    palette: 'rainbow',     // waterfall color scheme
    waterfallSpeed: 2,    // pixels scrolled per frame
    maxHold: true,          // render max hold cyan trace
    monitor: true,          // hear the captured audio
    lna: false,             // LNA gain (+10dB boost)
    smoothing: 0.25,        // Web Audio smoothing

    // Virtual generator & simulation settings (from removed dashboard widgets)
    genWaveform: 'sine',
    genFrequency: 1000,
    genVolume: 20,
    theme: 'charcoal',
    glare: true,
    scanlines: true
  },

  batteryLevel: 1.0,

  // Touch Menu State
  menu: {
    active: false,
    currentLevel: 'root',   // 'root', 'freq', 'amplitude', 'bw', 'display', 'marker', 'gen'
    history: []
  }
};

// --- DOM References ---
const DOM = {
  // Canvases & Resizing wrappers
  spectrumCanvas: document.getElementById('spectrumCanvas'),
  waterfallCanvas: document.getElementById('waterfallCanvas'),
  tinysaScreen: document.getElementById('tinysaScreen'),
  spectrumWrapper: document.getElementById('spectrumWrapper'),
  waterfallWrapper: document.getElementById('waterfallWrapper'),
  screenDivider: document.getElementById('screenDivider'),

  // Buttons
  btnStartCapture: document.getElementById('btnStartCapture'),
  btnStartMic: document.getElementById('btnStartMic'),
  btnStopAudio: document.getElementById('btnStopAudio'),
  btnLoadFile: document.getElementById('btnLoadFile'),
  audioFileInput: document.getElementById('audioFileInput'),
  btnRecordVideo: document.getElementById('btnRecordVideo'),
  recordText: document.getElementById('recordText'),

  // File Player Controls
  filePlayerContainer: document.getElementById('filePlayerContainer'),
  fileName: document.getElementById('fileName'),
  fileTime: document.getElementById('fileTime'),
  btnPlayPause: document.getElementById('btnPlayPause'),
  playPauseIcon: document.getElementById('playPauseIcon'),
  playPauseText: document.getElementById('playPauseText'),
  fileProgress: document.getElementById('fileProgress'),

  // YouTube Downloader Controls
  youtubeUrlInput: document.getElementById('youtubeUrlInput'),
  btnLoadYoutube: document.getElementById('btnLoadYoutube'),
  youtubeProgressContainer: document.getElementById('youtubeProgressContainer'),
  youtubeStatusText: document.getElementById('youtubeStatusText'),
  youtubePercent: document.getElementById('youtubePercent'),
  youtubeProgressFill: document.getElementById('youtubeProgressFill'),

  // (Signal Gen & Cosmetic Controls are now handled purely via internal state settings)

  // Device Shell Elements
  tinysaDevice: document.getElementById('tinysaDevice'),
  powerSwitch: document.getElementById('powerSwitch'),
  screenReflection: document.getElementById('screenReflection'),
  crtScanlines: document.getElementById('crtScanlines'),
  jogWheel: document.getElementById('jogWheel'),

  // Touch Menu
  touchPrompt: document.getElementById('touchPrompt'),
  touchMenu: document.getElementById('touchMenu'),
  menuList: document.getElementById('menuList'),

  // HUD Labels
  hudMarkerInfo: document.getElementById('hudMarkerInfo'),
  hudRefLevel: document.getElementById('hudRefLevel'),
  hudLna: document.getElementById('hudLna'),
  hudDbDiv: document.getElementById('hudDbDiv'),
  hudRbw: document.getElementById('hudRbw'),
  hudVbw: document.getElementById('hudVbw'),
  hudSweep: document.getElementById('hudSweep'),
  hudStartFreq: document.getElementById('hudStartFreq'),
  hudCenterSpan: document.getElementById('hudCenterSpan'),
  hudStopFreq: document.getElementById('hudStopFreq'),
  audioSourceHud: document.getElementById('audioSourceHud')
};

// --- Battery Status Syncing ---
function updateBattery(level) {
  state.batteryLevel = level;

  // Update DOM overlays if elements are available
  const batteryLevelEl = document.querySelector('#batteryIndicator .battery-level');
  const batteryTextEl = document.querySelector('#batteryIndicator .battery-text');

  if (batteryLevelEl) {
    batteryLevelEl.style.width = `${Math.round(level * 100)}%`;
  }
  if (batteryTextEl) {
    batteryTextEl.innerText = `${Math.round(level * 100)}%`;
  }
}

function initBatteryStatus() {
  if (navigator.getBattery) {
    navigator.getBattery()
      .then(battery => {
        updateBattery(battery.level);

        // Listen for changes
        battery.addEventListener('levelchange', () => {
          updateBattery(battery.level);
        });
      })
      .catch(err => {
        console.warn("Battery status API failed:", err);
        updateBattery(1.0);
      });
  } else {
    updateBattery(1.0);
  }
}

// --- Initialization ---
window.addEventListener('DOMContentLoaded', () => {
  setupCanvases();
  setupEventListeners();
  initBatteryStatus();
  updateHUDLabels();
  startDummyAnimation(); // Start grid lines drawing before audio is connected
});

// Setup canvas sizes & screen buffers
function setupCanvases() {
  state.spectrumCanvas = DOM.spectrumCanvas;
  state.spectrumCtx = state.spectrumCanvas.getContext('2d');

  state.waterfallCanvas = DOM.waterfallCanvas;
  state.waterfallCtx = state.waterfallCanvas.getContext('2d');

  disableWaterfallSmoothing();

  // Create offscreen canvas for smooth waterfall scrolling buffer
  state.waterfallOffscreenCanvas = document.createElement('canvas');
  state.waterfallOffscreenCanvas.width = state.waterfallCanvas.width;
  state.waterfallOffscreenCanvas.height = state.waterfallCanvas.height;
  state.waterfallOffscreenCtx = state.waterfallOffscreenCanvas.getContext('2d');
  state.waterfallOffscreenCtx.fillStyle = '#040808';
  state.waterfallOffscreenCtx.fillRect(0, 0, state.waterfallOffscreenCanvas.width, state.waterfallOffscreenCanvas.height);

  // Disable offscreen buffer image smoothing
  state.waterfallOffscreenCtx.imageSmoothingEnabled = false;
  state.waterfallOffscreenCtx.mozImageSmoothingEnabled = false;
  state.waterfallOffscreenCtx.webkitImageSmoothingEnabled = false;
  state.waterfallOffscreenCtx.msImageSmoothingEnabled = false;
}

function disableWaterfallSmoothing() {
  const ctx = state.waterfallCtx;
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.mozImageSmoothingEnabled = false;
  ctx.webkitImageSmoothingEnabled = false;
  ctx.msImageSmoothingEnabled = false;
}

// Reset/Clear visualizer data arrays
function initDataArrays() {
  if (!state.analyser) return;
  const bufferLength = state.analyser.frequencyBinCount;
  state.dataArray = new Float32Array(bufferLength);
  state.maxHoldArray = new Float32Array(bufferLength);
  state.maxHoldArray.fill(-200); // Initialize below threshold
}

// --- Audio Engine Core ---

// Initialize Audio Context and base analyzer nodes
function initAudio() {
  if (state.audioCtx) return true;

  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    state.audioCtx = new AudioContextClass();

    // Create Analyser Node
    state.analyser = state.audioCtx.createAnalyser();
    state.analyser.fftSize = state.settings.fftSize;
    state.analyser.smoothingTimeConstant = state.settings.smoothing;

    // Create Master Gain Node (RF Input stage)
    state.gainNode = state.audioCtx.createGain();
    state.gainNode.gain.value = 1.0;
    state.gainNode.connect(state.analyser);

    // Create Monitor Pass-Through Node (to let users hear what they play)
    state.monitorNode = state.audioCtx.createGain();
    state.monitorNode.gain.value = state.settings.monitor ? 1.0 : 0.0;

    // Connect analyzer to monitor node, and monitor to speakers
    state.analyser.connect(state.monitorNode);
    state.monitorNode.connect(state.audioCtx.destination);

    // Setup Signal Generator gain
    state.genGainNode = state.audioCtx.createGain();
    // Signal generator feeds into the front-end RF input gainNode
    state.genGainNode.connect(state.gainNode);
    // Gen output level based on volume state setting
    state.genGainNode.gain.value = parseInt(state.settings.genVolume) / 100;

    initDataArrays();
    updatePhysicalGain();
    return true;
  } catch (error) {
    console.error("Failed to initialize AudioContext:", error);
    alert("AudioContext is not supported by your browser.");
    return false;
  }
}

// Start screen share tab capture
async function startTabCapture() {
  if (!initAudio()) return;

  stopAllInputs();

  try {
    // Attempt screen share audio grab
    const captureStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        width: { ideal: 320 },
        height: { ideal: 240 },
        frameRate: { ideal: 5 }
      },
      audio: true
    });

    const audioTracks = captureStream.getAudioTracks();
    if (audioTracks.length === 0) {
      // Stream started but user did not select 'share audio'
      captureStream.getTracks().forEach(track => track.stop());
      alert("No audio track detected! Make sure you share a tab and check the 'Share tab audio' checkbox before clicking Share.");
      return;
    }

    // If video track exists, disable/hide it so we don't waste CPU rendering video frames
    captureStream.getVideoTracks().forEach(track => {
      track.enabled = false;
    });

    state.stream = captureStream;

    // Connect stream audio to audio node
    state.sourceNode = state.audioCtx.createMediaStreamSource(captureStream);
    state.sourceNode.connect(state.gainNode);

    // Handle stream termination (user clicks 'Stop Sharing' in browser bar)
    audioTracks[0].onended = () => {
      disconnectAudio();
    };

    state.activeSourceType = 'tab';
    DOM.audioSourceHud.innerText = "SOURCE: TAB AUDIO";
    DOM.audioSourceHud.classList.add('connected');

    showDisconnectButton(true);
    startVisualizerLoop();
    resumeAudioContext();
  } catch (err) {
    console.warn("Screen share cancel or failure:", err);
  }
}

// Start Microphone Capture
async function startMicCapture() {
  if (!initAudio()) return;

  stopAllInputs();

  try {
    const micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      },
      video: false
    });

    state.stream = micStream;
    state.sourceNode = state.audioCtx.createMediaStreamSource(micStream);
    state.sourceNode.connect(state.gainNode);

    state.activeSourceType = 'mic';
    DOM.audioSourceHud.innerText = "SOURCE: MICROPHONE";
    DOM.audioSourceHud.classList.add('connected');

    showDisconnectButton(true);
    startVisualizerLoop();
    resumeAudioContext();
  } catch (err) {
    console.error("Failed to access microphone:", err);
    alert("Microphone access was denied or failed. Please check site permissions.");
  }
}

// Resume AudioContext if suspended (browser security policies)
async function resumeAudioContext() {
  if (state.audioCtx && state.audioCtx.state === 'suspended') {
    await state.audioCtx.resume();
  }
}

// Disconnect active hardware streams
function stopAllInputs() {
  if (state.stream) {
    state.stream.getTracks().forEach(track => track.stop());
    state.stream = null;
  }
  if (state.fileAudioElement) {
    state.fileAudioElement.pause();
  }
  if (state.sourceNode) {
    state.sourceNode.disconnect();
    state.sourceNode = null;
  }

  DOM.filePlayerContainer.classList.add('hidden');

  DOM.audioSourceHud.innerText = "SOURCE: DISCONNECTED";
  DOM.audioSourceHud.classList.remove('connected');
  state.activeSourceType = 'disconnected';
}

// --- Front-End LNA & Calibration Helpers ---
function getOffsetDb() {
  // Real LNA logic compensation:
  // Since we apply physical pre-amplifier gain of (LNA ? 15 : 0),
  // we subtract that same physical gain to keep the display calibrated.
  const physicalGainDb = state.settings.lna ? 15 : 0;
  return -physicalGainDb;
}

function updatePhysicalGain() {
  if (!state.audioCtx || !state.gainNode) return;

  // Real LNA logic:
  // LNA ON gives +15 dB boost to the physical input signal.
  const physicalGainDb = state.settings.lna ? 15 : 0;

  // Convert dB to linear gain: gain = 10^(dB/20)
  const linearGain = Math.pow(10, physicalGainDb / 20);

  // Smoothly transition the gain value to avoid audio pops/clicks and display glitches
  state.gainNode.gain.setTargetAtTime(linearGain, state.audioCtx.currentTime, 0.05);
}

function renderCompositeCanvas() {
  if (!DOM.compositeCanvas || !DOM.compositeCtx) return;
  const comp = DOM.compositeCanvas;
  const ctx = DOM.compositeCtx;
  const spec = DOM.spectrumCanvas;
  const water = DOM.waterfallCanvas;

  const w = comp.width;
  const h = comp.height;

  // Clear background with screen color so the divider line blends correctly
  ctx.fillStyle = '#040808';
  ctx.fillRect(0, 0, w, h);

  // Draw spectrum background & canvas (stretched horizontally if width differs)
  ctx.drawImage(spec, 0, 0, w, spec.height);

  // Draw divider line
  ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
  ctx.fillRect(0, spec.height, w, 6);

  // Draw waterfall canvas (stretched horizontally if width differs)
  ctx.drawImage(water, 0, spec.height + 6, w, water.height);

  // Draw HUD overlay
  drawHudToCanvasContext(ctx);

  // Draw Touch Menu overlay
  if (state.menu.active) {
    drawTouchMenuToCanvasContext(ctx);
  }
}

function drawHudToCanvasContext(ctx) {
  const w = ctx.canvas.width;
  const specH = DOM.spectrumCanvas.height;
  const totalH = ctx.canvas.height;

  ctx.fillStyle = '#ffffff';
  ctx.font = '11px "Share Tech Mono", monospace';
  ctx.shadowBlur = 1;
  ctx.shadowColor = '#000000';

  const offsetDb = getOffsetDb();

  // Marker Info
  let markerText = "";
  if (state.marker.active) {
    const freqString = formatFrequency(state.marker.freq);
    markerText = `▶ 1T ${freqString} ${state.marker.db.toFixed(1)}dB`;
    ctx.fillStyle = '#ffff00';
  } else {
    const peak = getPeakFrequencyInfo();
    const freqString = formatFrequency(peak.freq);
    markerText = `▶ 1T ${freqString} ${(peak.db + offsetDb).toFixed(1)}dB`;
    ctx.fillStyle = '#39ff14';
  }
  ctx.fillText(markerText, 10, 20);

  // Ref Level
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`${state.settings.refLevel} dBm`, w - 75, 20);

  // LNA Status
  ctx.fillStyle = state.settings.lna ? '#39ff14' : '#64748b';
  ctx.fillText(state.settings.lna ? "LNA ON" : "LNA OFF", 10, 36);

  // db/div
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`${state.settings.dbDiv} dB/`, w - 50, 36);

  // RBW, VBW, Sweep
  ctx.fillStyle = '#8ba9ff';
  if (state.audioCtx) {
    const rbwHz = Math.round(state.audioCtx.sampleRate / state.settings.fftSize);
    const sweepMs = Math.round(state.settings.fftSize * 1.5);
    ctx.fillText(`RBW: ${rbwHz}Hz`, 10, 65);
    ctx.fillText(`VBW: ${rbwHz}Hz`, 10, 80);
    ctx.fillText(`Sweep: ${sweepMs}ms`, 10, 95);
  }

  // Audio Source HUD
  ctx.fillStyle = state.activeSourceType !== 'disconnected' ? '#00ffff' : '#ff3131';
  ctx.fillText(`SOURCE: ${state.activeSourceType.toUpperCase()}`, w - 150, 65);

  // Bottom row frequency limits
  ctx.fillStyle = '#ffff00';
  ctx.fillText(`START ${formatFrequency(state.settings.minFreq)}`, 10, specH - 8);
  const span = state.settings.maxFreq - state.settings.minFreq;
  ctx.fillText(`SPAN ${formatFrequency(span)}`, w / 2 - 50, specH - 8);
  ctx.fillText(`STOP ${formatFrequency(state.settings.maxFreq)}`, w - 120, specH - 8);

  // Battery Indicator (drawn at the bottom-left of the waterfall area)
  const batX = 10;
  const batY = totalH - 18;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1;
  ctx.strokeRect(batX, batY, 18, 10);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(batX + 18, batY + 3, 2, 4); // tip
  ctx.fillStyle = '#39ff14';
  ctx.fillRect(batX + 2, batY + 2, 14 * state.batteryLevel, 6); // level

  ctx.shadowBlur = 0;
}

function drawTouchMenuToCanvasContext(ctx) {
  const w = ctx.canvas.width;
  const menuW = 120;
  const totalH = ctx.canvas.height;

  // Background
  ctx.fillStyle = 'rgba(4, 8, 8, 0.95)';
  ctx.fillRect(w - menuW, 0, menuW, totalH);

  // Left border
  ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
  ctx.fillRect(w - menuW, 0, 2, totalH);

  // Header
  ctx.fillStyle = '#121818';
  ctx.fillRect(w - menuW + 2, 0, menuW - 2, 30);
  ctx.fillStyle = '#ffff00';
  ctx.font = 'bold 10px "Orbitron", sans-serif';
  ctx.fillText("MENU", w - menuW + 40, 18);

  // Sub-items
  const buttons = DOM.menuList.getElementsByTagName('button');
  ctx.font = '11px "Share Tech Mono", monospace';

  for (let i = 0; i < buttons.length; i++) {
    const y = 30 + i * 36;
    if (y > totalH) break;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.beginPath();
    ctx.moveTo(w - menuW + 2, y + 36);
    ctx.lineTo(w, y + 36);
    ctx.stroke();

    const text = buttons[i].innerText;
    ctx.fillStyle = buttons[i].classList.contains('active-item') ? '#ffff00' : (buttons[i].classList.contains('back-btn') ? '#ff3131' : '#ffffff');
    ctx.fillText(text, w - menuW + 10, y + 22);
  }
}

// --- In-Place FFT Implementation & Offline Video/Audio Muxing ---
function bitReverse(re, im) {
  const n = re.length;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      let temp = re[i]; re[i] = re[j]; re[j] = temp;
      temp = im[i]; im[i] = im[j]; im[j] = temp;
    }
    let bit = n >> 1;
    while (bit > 0 && j >= bit) {
      j -= bit;
      bit >>= 1;
    }
    j += bit;
  }
}

function fft(re, im) {
  const n = re.length;
  bitReverse(re, im);

  for (let len = 2; len <= n; len <<= 1) {
    const angle = -2 * Math.PI / len;
    const wlen_r = Math.cos(angle);
    const wlen_i = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let w_r = 1;
      let w_i = 0;
      for (let j = 0; j < len / 2; j++) {
        const u_r = re[i + j];
        const u_i = im[i + j];
        const t_r = re[i + j + len / 2] * w_r - im[i + j + len / 2] * w_i;
        const t_i = re[i + j + len / 2] * w_i + im[i + j + len / 2] * w_r;
        re[i + j] = u_r + t_r;
        im[i + j] = u_i + t_i;
        re[i + j + len / 2] = u_r - t_r;
        im[i + j + len / 2] = u_i - t_i;
        const next_w_r = w_r * wlen_r - w_i * wlen_i;
        const next_w_i = w_r * wlen_i + w_i * wlen_r;
        w_r = next_w_r;
        w_i = next_w_i;
      }
    }
  }
}

let renderCancelRequested = false;

async function startRecording() {
  if (state.isRecording || !state.fileAudioUrl) return;

  renderCancelRequested = false;
  DOM.recordText.innerText = "Decoding...";
  DOM.btnRecordVideo.classList.remove('btn-secondary');
  DOM.btnRecordVideo.classList.add('btn-danger');
  DOM.fileProgress.disabled = true;
  state.isRecording = true;

  // Pause any active real-time playback
  if (state.fileAudioElement) {
    state.fileAudioElement.pause();
    updatePlayPauseUI(false);
  }

  // Stop real-time visualizer loop
  state.renderActive = false;
  if (state.animationFrameId) {
    cancelAnimationFrame(state.animationFrameId);
    state.animationFrameId = null;
  }

  try {
    // Ensure the main audio context is active
    if (state.audioCtx && state.audioCtx.state === 'suspended') {
      try {
        await state.audioCtx.resume();
      } catch (e) {
        console.warn("Could not resume main audio context:", e);
      }
    }

    // 1. Fetch and decode audio file
    const response = await fetch(state.fileAudioUrl);
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await state.audioCtx.decodeAudioData(arrayBuffer);

    if (renderCancelRequested) {
      resetRecordingState();
      return;
    }

    // 2. Resample the decoded audio buffer to 48000 Hz in JavaScript
    // This avoids browser-specific OfflineAudioContext hangs, autoplay policy locks, and audio thread deadlocks.
    DOM.recordText.innerText = "Resampling 0%";
    await new Promise(resolve => setTimeout(resolve, 50));

    const targetSampleRate = 48000;

    // Retrieve duration from the audio element (more reliable) or fallback to decoded buffer
    let duration = audioBuffer.duration;
    if (state.fileAudioElement && state.fileAudioElement.duration && isFinite(state.fileAudioElement.duration) && state.fileAudioElement.duration > 0) {
      duration = state.fileAudioElement.duration;
    }

    // Safety check: ensure duration is finite, positive, and reasonable
    if (!isFinite(duration) || isNaN(duration) || duration <= 0) {
      throw new Error("Invalid audio duration: " + duration);
    }

    // Limit maximum duration to 1 hour (3600 seconds) to prevent memory issues
    if (duration > 3600) {
      duration = 3600;
    }

    const originalSampleRate = audioBuffer.sampleRate;
    if (!isFinite(originalSampleRate) || isNaN(originalSampleRate) || originalSampleRate <= 0) {
      throw new Error("Invalid original sample rate: " + originalSampleRate);
    }

    let originalChannelData;
    if (audioBuffer.numberOfChannels > 0) {
      originalChannelData = audioBuffer.getChannelData(0);
    } else {
      // Create a silent buffer if there are no audio tracks
      originalChannelData = new Float32Array(Math.ceil(duration * originalSampleRate));
    }

    const targetLength = Math.ceil(duration * targetSampleRate);
    const channelData = new Float32Array(targetLength);

    const rateRatio = originalSampleRate / targetSampleRate;

    // Yield and update progress every 100,000 samples to keep the UI highly responsive
    const yieldInterval = 100000;
    for (let i = 0; i < targetLength; i++) {
      if (i > 0 && i % yieldInterval === 0) {
        if (renderCancelRequested) {
          resetRecordingState();
          return;
        }
        const resamplePct = Math.round((i / targetLength) * 100);
        DOM.recordText.innerText = `Resampling ${resamplePct}%`;
        await new Promise(resolve => setTimeout(resolve, 0));
      }

      const srcIdx = i * rateRatio;
      const index = Math.floor(srcIdx);
      const fraction = srcIdx - index;

      const val1 = (index >= 0 && index < originalChannelData.length) ? originalChannelData[index] : 0;
      const val2 = (index + 1 >= 0 && index + 1 < originalChannelData.length) ? originalChannelData[index + 1] : val1;

      channelData[i] = val1 + fraction * (val2 - val1);
    }
    DOM.recordText.innerText = "Resampling 100%";
    await new Promise(resolve => setTimeout(resolve, 50));

    // 3. Dynamically import webm-muxer
    DOM.recordText.innerText = "Importing muxer...";
    await new Promise(resolve => setTimeout(resolve, 50));
    const { Muxer, ArrayBufferTarget } = await import('https://cdn.jsdelivr.net/npm/webm-muxer/+esm');

    if (renderCancelRequested) {
      resetRecordingState();
      return;
    }

    DOM.recordText.innerText = "Muxer init...";
    await new Promise(resolve => setTimeout(resolve, 50));
    // Create Muxer
    const muxer = new Muxer({
      target: new ArrayBufferTarget(),
      video: {
        codec: 'V_VP8',
        width: 880,
        height: 480
      },
      audio: {
        codec: 'A_OPUS',
        numberOfChannels: 1,
        sampleRate: targetSampleRate
      }
    });

    if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') {
      throw new Error("WebCodecs (VideoEncoder/AudioEncoder) is not supported in this browser. Please use Chrome or Edge.");
    }

    DOM.recordText.innerText = "Video Encoder init...";
    await new Promise(resolve => setTimeout(resolve, 50));
    // 4. Create WebCodecs Encoders
    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (e) => {
        console.error("VideoEncoder error:", e);
        alert("VideoEncoder error: " + e.message);
      }
    });
    videoEncoder.configure({
      codec: 'vp8',
      width: 880,
      height: 480,
      bitrate: 1500000
    });

    DOM.recordText.innerText = "Audio Encoder init...";
    await new Promise(resolve => setTimeout(resolve, 50));
    const audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => {
        console.error("AudioEncoder error:", e);
        alert("AudioEncoder error: " + e.message);
      }
    });
    audioEncoder.configure({
      codec: 'opus',
      numberOfChannels: 1,
      sampleRate: targetSampleRate,
      bitrate: 128000
    });

    if (renderCancelRequested) {
      resetRecordingState();
      return;
    }

    DOM.recordText.innerText = "Canvas init...";
    await new Promise(resolve => setTimeout(resolve, 50));
    // 5. Setup composite canvases
    if (!DOM.compositeCanvas) {
      DOM.compositeCanvas = document.createElement('canvas');
      DOM.compositeCanvas.width = 880;
      DOM.compositeCanvas.height = 480;
      DOM.compositeCtx = DOM.compositeCanvas.getContext('2d');
    }

    DOM.recordText.innerText = "Window init...";
    await new Promise(resolve => setTimeout(resolve, 50));
    // Pre-calculate Hann window of fftSize
    const fftSize = state.settings.fftSize;
    const binCount = fftSize / 2;
    const hannWindow = new Float32Array(fftSize);
    for (let i = 0; i < fftSize; i++) {
      hannWindow[i] = 0.5 * (1 - Math.cos(2 * Math.PI * i / (fftSize - 1)));
    }

    // Override visualizer data arrays for background processing
    state.dataArray = new Float32Array(binCount);
    state.maxHoldArray = new Float32Array(binCount);
    state.maxHoldArray.fill(-120);

    const totalFrames = Math.ceil(duration * 30);
    let frameIndex = 0;
    let audioSamplesEncoded = 0;

    DOM.recordText.innerText = "Starting render...";
    await new Promise(resolve => setTimeout(resolve, 50));

    // 6. Frame rendering batch loop (runs fast offline but yields to keep browser responsive)
    async function renderBatch() {
      if (renderCancelRequested) {
        resetRecordingState();
        return;
      }

      const startTime = performance.now();
      // Render multiple frames within a time budget (30ms if tab is visible, 200ms if hidden to render faster in background)
      const budget = document.hidden ? 200 : 30;

      while (frameIndex < totalFrames && (performance.now() - startTime) < budget) {
        const timestampUs = Math.round((frameIndex / 30) * 1000000);
        const centerSample = Math.round((frameIndex / 30) * targetSampleRate);
        const startSrc = centerSample - fftSize / 2;

        // Extract samples
        const fftRe = new Float32Array(fftSize);
        const fftIm = new Float32Array(fftSize);

        for (let i = 0; i < fftSize; i++) {
          const srcIdx = startSrc + i;
          const val = (srcIdx >= 0 && srcIdx < channelData.length) ? channelData[srcIdx] : 0;
          fftRe[i] = val * hannWindow[i]; // Apply windowing
          fftIm[i] = 0;
        }

        // Run Fast Fourier Transform in-place
        fft(fftRe, fftIm);

        // Compute decibels for positive frequency bins
        for (let k = 0; k < binCount; k++) {
          const mag = Math.sqrt(fftRe[k] * fftRe[k] + fftIm[k] * fftIm[k]);
          const normMag = (mag / fftSize) * 2; // scale Hann window amplitude
          const dbVal = 20 * Math.log10(Math.max(normMag, 1e-8));
          state.dataArray[k] = dbVal;

          // Max hold peak decay
          if (state.settings.maxHold) {
            if (dbVal > state.maxHoldArray[k]) {
              state.maxHoldArray[k] = dbVal;
            } else {
              state.maxHoldArray[k] = Math.max(state.maxHoldArray[k] - 0.1, -120);
            }
          }
        }

        // Render canvas views visually in-place
        drawSpectrum();
        drawWaterfall();
        renderCompositeCanvas();

        // Feed frame to encoder
        const videoFrame = new VideoFrame(DOM.compositeCanvas, { timestamp: timestampUs });
        videoEncoder.encode(videoFrame);
        videoFrame.close();

        frameIndex++;
      }

      // Encode matching audio segment for the processed video frames
      const targetAudioSamples = Math.min(channelData.length, Math.round((frameIndex / 30) * targetSampleRate));
      const audioChunkSize = 2048;

      while (audioSamplesEncoded < targetAudioSamples) {
        const chunkLength = Math.min(audioChunkSize, targetAudioSamples - audioSamplesEncoded);
        if (chunkLength <= 0) break;

        const chunkData = channelData.subarray(audioSamplesEncoded, audioSamplesEncoded + chunkLength);
        const audioTimestampUs = Math.round((audioSamplesEncoded / targetSampleRate) * 1000000);

        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: targetSampleRate,
          numberOfFrames: chunkLength,
          numberOfChannels: 1,
          timestamp: audioTimestampUs,
          data: chunkData
        });

        audioEncoder.encode(audioData);
        audioData.close();

        audioSamplesEncoded += chunkLength;
      }

      // Update UI feedback
      const pct = Math.round((frameIndex / totalFrames) * 100);
      DOM.recordText.innerText = `Render ${pct}%`;
      DOM.fileProgress.value = pct;

      const renderedSecs = (frameIndex / totalFrames) * duration;
      DOM.fileTime.innerText = `Render: ${formatTime(renderedSecs)} / ${formatTime(duration)}`;

      if (frameIndex < totalFrames) {
        setTimeout(renderBatch, 0);
      } else {
        // 7. Finalize video compilation
        DOM.recordText.innerText = "Finishing...";

        await Promise.all([
          videoEncoder.flush(),
          audioEncoder.flush()
        ]);
        muxer.finalize();

        // Download
        const blob = new Blob([muxer.target.buffer], { type: 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = url;
        const cleanName = DOM.fileName.innerText.replace(/\.[^/.]+$/, "");
        a.download = `${cleanName}_tinysa_render.webm`;
        document.body.appendChild(a);
        a.click();

        setTimeout(() => {
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }, 100);

        resetRecordingState();
      }
    }

    // Start batch loop
    setTimeout(renderBatch, 0);

  } catch (err) {
    console.error("Offline render failed:", err);
    alert("Rendering failed or WebCodecs is not supported.");
    resetRecordingState();
  }
}

function resetRecordingState() {
  state.isRecording = false;
  DOM.btnRecordVideo.classList.remove('btn-danger');
  DOM.btnRecordVideo.classList.add('btn-secondary');
  DOM.recordText.innerText = "Record";
  DOM.fileProgress.disabled = false;

  if (state.fileAudioElement) {
    const cur = state.fileAudioElement.currentTime;
    const dur = state.fileAudioElement.duration;
    DOM.fileProgress.value = dur ? (cur / dur) * 100 : 0;
    DOM.fileTime.innerText = `${formatTime(cur)} / ${formatTime(dur)}`;
  }

  // Re-initialize analyser arrays and restart live visualizer loop
  if (state.analyser) {
    initDataArrays();
  }
  startVisualizerLoop();
}

function stopRecording() {
  if (!state.isRecording) return;
  renderCancelRequested = true;
}

function toggleRecording() {
  if (state.isRecording) {
    stopRecording();
  } else {
    startRecording();
  }
}

// --- Local File Player Functions ---
let isDraggingProgress = false;

function formatTime(seconds) {
  if (isNaN(seconds) || !isFinite(seconds)) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function updatePlayPauseUI(isPlaying) {
  if (isPlaying) {
    DOM.playPauseIcon.innerText = "⏸";
    DOM.playPauseText.innerText = "Pause";
  } else {
    DOM.playPauseIcon.innerText = "▶";
    DOM.playPauseText.innerText = "Play";
  }
}

function togglePlayPause() {
  if (!state.fileAudioElement || state.activeSourceType !== 'file') return;

  if (state.fileAudioElement.paused) {
    state.fileAudioElement.play()
      .then(() => {
        updatePlayPauseUI(true);
      })
      .catch(err => {
        console.error("Play failed:", err);
      });
  } else {
    state.fileAudioElement.pause();
    updatePlayPauseUI(false);
  }
}

function initFileAudioElement() {
  if (state.fileAudioElement) return;

  state.fileAudioElement = document.createElement('audio');
  state.fileAudioElement.crossOrigin = "anonymous";
  state.fileSourceNode = state.audioCtx.createMediaElementSource(state.fileAudioElement);

  // Track state updates
  state.fileAudioElement.addEventListener('timeupdate', () => {
    if (!isDraggingProgress && state.fileAudioElement) {
      const current = state.fileAudioElement.currentTime;
      const duration = state.fileAudioElement.duration || 0;
      if (duration > 0) {
        DOM.fileProgress.value = (current / duration) * 100;
      } else {
        DOM.fileProgress.value = 0;
      }
      DOM.fileTime.innerText = `${formatTime(current)} / ${formatTime(duration)}`;
    }
  });

  state.fileAudioElement.addEventListener('durationchange', () => {
    if (state.fileAudioElement) {
      const current = state.fileAudioElement.currentTime;
      const duration = state.fileAudioElement.duration || 0;
      DOM.fileTime.innerText = `${formatTime(current)} / ${formatTime(duration)}`;
    }
  });

  state.fileAudioElement.addEventListener('ended', () => {
    updatePlayPauseUI(false);
    DOM.fileProgress.value = 0;
    if (state.fileAudioElement) {
      state.fileAudioElement.currentTime = 0;
    }
    if (state.isRecording) {
      stopRecording();
    }
  });
}

function handleFileSelect(event) {
  const file = event.target.files[0];
  if (!file) return;

  // Reset target value so the same file can be loaded consecutively
  event.target.value = '';

  if (!initAudio()) return;
  stopAllInputs();

  initFileAudioElement();

  // Revoke old blob URL
  if (state.fileAudioUrl) {
    URL.revokeObjectURL(state.fileAudioUrl);
  }
  state.fileAudioUrl = URL.createObjectURL(file);
  state.fileAudioElement.src = state.fileAudioUrl;

  // Route file element source to analyser
  state.sourceNode = state.fileSourceNode;
  state.sourceNode.connect(state.gainNode);

  state.activeSourceType = 'file';
  DOM.audioSourceHud.innerText = "SOURCE: FILE INPUT";
  DOM.audioSourceHud.classList.add('connected');

  DOM.fileName.innerText = file.name;
  DOM.fileTime.innerText = "0:00 / 0:00";
  DOM.fileProgress.value = 0;

  DOM.filePlayerContainer.classList.remove('hidden');
  showDisconnectButton(true);

  // Play audio
  state.fileAudioElement.play()
    .then(() => {
      updatePlayPauseUI(true);
    })
    .catch(err => {
      console.warn("Autoplay was blocked or failed:", err);
      updatePlayPauseUI(false);
    });

  startVisualizerLoop();
  resumeAudioContext();
}

function loadAudioFromUrl(url, name) {
  if (!initAudio()) return;
  stopAllInputs();

  initFileAudioElement();

  // Revoke old blob URL if any
  if (state.fileAudioUrl) {
    URL.revokeObjectURL(state.fileAudioUrl);
    state.fileAudioUrl = null;
  }
  
  // Set remote server URL source
  state.fileAudioElement.src = url;

  // Route file element source to analyser
  state.sourceNode = state.fileSourceNode;
  state.sourceNode.connect(state.gainNode);

  state.activeSourceType = 'file';
  DOM.audioSourceHud.innerText = "SOURCE: YOUTUBE AUDIO";
  DOM.audioSourceHud.classList.add('connected');

  DOM.fileName.innerText = name;
  DOM.fileTime.innerText = "0:00 / 0:00";
  DOM.fileProgress.value = 0;

  DOM.filePlayerContainer.classList.remove('hidden');
  showDisconnectButton(true);

  // Play audio
  state.fileAudioElement.play()
    .then(() => {
      updatePlayPauseUI(true);
    })
    .catch(err => {
      console.warn("Autoplay was blocked or failed:", err);
      updatePlayPauseUI(false);
    });

  startVisualizerLoop();
  resumeAudioContext();
}

function loadYoutubeAudio() {
  const url = DOM.youtubeUrlInput.value.trim();
  if (!url) {
    alert("Please enter a YouTube video or audio link.");
    return;
  }

  // Show progress panel & disable buttons
  DOM.youtubeProgressContainer.classList.remove('hidden');
  DOM.youtubeStatusText.innerText = "Connecting to download server...";
  DOM.youtubePercent.innerText = "0%";
  DOM.youtubeProgressFill.style.width = "0%";

  DOM.btnLoadYoutube.disabled = true;
  DOM.btnLoadYoutube.classList.add('loading');

  const eventSource = new EventSource('/api/download?url=' + encodeURIComponent(url));

  eventSource.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);

      if (data.status === 'initializing') {
        DOM.youtubeStatusText.innerText = data.message || "Initializing downloader...";
      } else if (data.status === 'downloading') {
        DOM.youtubeStatusText.innerText = "Downloading from YouTube...";
        DOM.youtubePercent.innerText = `${data.percent}%`;
        DOM.youtubeProgressFill.style.width = `${data.percent}%`;
      } else if (data.status === 'processing') {
        DOM.youtubeStatusText.innerText = data.message || "Processing/converting audio...";
        DOM.youtubePercent.innerText = "100%";
        DOM.youtubeProgressFill.style.width = "100%";
      } else if (data.status === 'completed') {
        DOM.youtubeStatusText.innerText = "Download complete! Loading visualizer...";
        eventSource.close();

        // Load into player
        loadAudioFromUrl(data.url, data.title);

        setTimeout(() => {
          DOM.youtubeProgressContainer.classList.add('hidden');
          DOM.btnLoadYoutube.disabled = false;
          DOM.btnLoadYoutube.classList.remove('loading');
          DOM.youtubeUrlInput.value = '';
        }, 1500);

      } else if (data.status === 'error') {
        DOM.youtubeStatusText.innerText = `Error: ${data.error}`;
        eventSource.close();

        setTimeout(() => {
          DOM.youtubeProgressContainer.classList.add('hidden');
          DOM.btnLoadYoutube.disabled = false;
          DOM.btnLoadYoutube.classList.remove('loading');
        }, 5000);
      }
    } catch (e) {
      console.error("Failed to parse SSE message:", e);
    }
  };

  eventSource.onerror = (err) => {
    console.error("EventSource failed:", err);
    DOM.youtubeStatusText.innerText = "Connection lost. Downloader failed.";
    eventSource.close();

    setTimeout(() => {
      DOM.youtubeProgressContainer.classList.add('hidden');
      DOM.btnLoadYoutube.disabled = false;
      DOM.btnLoadYoutube.classList.remove('loading');
    }, 4000);
  };
}

// Main stop handler
function disconnectAudio() {
  stopAllInputs();
  stopSignalGenerator();
  showDisconnectButton(false);
}

function showDisconnectButton(visible) {
  if (visible) {
    DOM.btnStopAudio.classList.remove('hidden');
  } else {
    DOM.btnStopAudio.classList.add('hidden');
  }
}

// --- RF / Audio Signal Generator (Synth) ---

function toggleSignalGenerator() {
  if (!initAudio()) return;

  state.isGenActive = !state.isGenActive;
  if (state.isGenActive) {
    startSignalGenerator();
  } else {
    stopSignalGenerator();
  }
}

function startSignalGenerator() {
  if (!state.audioCtx) return;
  resumeAudioContext();

  stopSignalGenerator(); // Clear existing

  const wave = state.settings.genWaveform;
  const freq = parseFloat(state.settings.genFrequency);

  if (wave === 'noise') {
    // Generate white noise using AudioBuffer
    const bufferSize = 2 * state.audioCtx.sampleRate;
    const noiseBuffer = state.audioCtx.createBuffer(1, bufferSize, state.audioCtx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = Math.random() * 2 - 1;
    }

    const noiseSource = state.audioCtx.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;

    state.genNode = noiseSource;
    state.genNode.connect(state.genGainNode);
    noiseSource.start();
  } else {
    // Standard oscillator
    const osc = state.audioCtx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, state.audioCtx.currentTime);

    state.genNode = osc;
    state.genNode.connect(state.genGainNode);
    osc.start();
  }

  state.isGenActive = true;

  if (state.activeSourceType === 'disconnected') {
    state.activeSourceType = 'generator';
    DOM.audioSourceHud.innerText = "SOURCE: SIGNAL GEN";
    DOM.audioSourceHud.classList.add('connected');
    startVisualizerLoop();
  }

  if (state.isSweepActive) {
    startSweep();
  }
}

function stopSignalGenerator() {
  if (state.genNode) {
    try {
      state.genNode.stop();
    } catch (e) { }
    state.genNode.disconnect();
    state.genNode = null;
  }

  stopSweep();
  state.isGenActive = false;

  if (state.activeSourceType === 'generator') {
    disconnectAudio();
  }
}

// Frequency Sweep Implementation
function toggleSweep() {
  state.isSweepActive = !state.isSweepActive;
  if (state.isSweepActive) {
    startSweep();
  } else {
    stopSweep();
    updateGenFrequency();
  }
}

function startSweep() {
  stopSweep();
  if (!state.isGenActive || state.settings.genWaveform === 'noise') return;

  state.isSweepActive = true;
  state.sweepStartTime = performance.now();

  function runSweep(time) {
    if (!state.isSweepActive || !state.genNode || state.settings.genWaveform === 'noise') return;

    const elapsed = (time - state.sweepStartTime) % state.sweepDuration;
    const progress = elapsed / state.sweepDuration;

    // Logarithmic sweep
    const logStart = Math.log(state.sweepStartFreq);
    const logEnd = Math.log(state.sweepEndFreq);
    const currentFreq = Math.exp(logStart + progress * (logEnd - logStart));

    state.genNode.frequency.setValueAtTime(currentFreq, state.audioCtx.currentTime);
    state.settings.genFrequency = Math.round(currentFreq);

    state.sweepAnimationId = requestAnimationFrame(runSweep);
  }

  state.sweepAnimationId = requestAnimationFrame(runSweep);
}

function stopSweep() {
  state.isSweepActive = false;
  if (state.sweepAnimationId) {
    cancelAnimationFrame(state.sweepAnimationId);
    state.sweepAnimationId = null;
  }
}

function updateGenFrequency() {
  const freq = state.settings.genFrequency;
  if (state.isGenActive && state.genNode && !state.isSweepActive && state.settings.genWaveform !== 'noise') {
    state.genNode.frequency.setValueAtTime(freq, state.audioCtx.currentTime);
  }
}

function updateGenVolume() {
  const vol = parseInt(state.settings.genVolume);
  if (state.genGainNode) {
    state.genGainNode.gain.setValueAtTime(vol / 100, state.audioCtx.currentTime);
  }
}

// --- Visualizer Rendering Engine ---

function startVisualizerLoop() {
  if (state.renderActive) return;
  state.renderActive = true;

  if (state.animationFrameId) {
    cancelAnimationFrame(state.animationFrameId);
  }

  function loop() {
    if (!state.renderActive) return;

    // Grab FFT data if active
    if (state.analyser && state.dataArray) {
      state.analyser.getFloatFrequencyData(state.dataArray);

      // Update max hold data array
      if (state.settings.maxHold) {
        for (let i = 0; i < state.dataArray.length; i++) {
          const val = state.dataArray[i];
          // Slow decay peak hold: max hold value decays slightly but captures peaks instantly
          if (val > state.maxHoldArray[i]) {
            state.maxHoldArray[i] = val;
          } else {
            // Decay peak hold trace downwards slowly (around 0.1 dB per frame)
            state.maxHoldArray[i] = Math.max(state.maxHoldArray[i] - 0.1, -120);
          }
        }
      }
    }

    drawSpectrum();
    drawWaterfall();

    if (state.isRecording) {
      renderCompositeCanvas();
    }

    state.animationFrameId = requestAnimationFrame(loop);
  }

  state.animationFrameId = requestAnimationFrame(loop);
}

// Renders the static/idle screen overlay
function startDummyAnimation() {
  if (state.renderActive) return;

  const dummyDataArray = new Float32Array(1024);
  dummyDataArray.fill(-120);

  function drawDummy() {
    if (state.renderActive) return;

    // Simulate low ambient noise floor (-95 to -105 dB)
    for (let i = 0; i < dummyDataArray.length; i++) {
      dummyDataArray[i] = -100 + (Math.random() * 8 - 4);
    }

    state.dataArray = dummyDataArray;
    drawSpectrum();
    drawWaterfallDummy();
    requestAnimationFrame(drawDummy);
  }
  requestAnimationFrame(drawDummy);
}

// Draw Grid, Spectrum Traces, Marker overlays
function drawSpectrum() {
  const ctx = state.spectrumCtx;
  const w = state.spectrumCanvas.width;
  const h = state.spectrumCanvas.height;

  // 1. Draw Background
  ctx.fillStyle = '#040808';
  ctx.fillRect(0, 0, w, h);

  // 2. Draw Grid Lines (Spectrum analyzer grids are usually 10x10)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 4]); // Dotted lines for grid

  const divX = 10;
  const divY = 10;

  // Vertical grid lines
  for (let i = 1; i < divX; i++) {
    const x = (w / divX) * i;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Horizontal grid lines
  for (let i = 1; i < divY; i++) {
    const y = (h / divY) * i;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();

    // Draw dBm scale marker inside screen on right border
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.font = '9px "Share Tech Mono", monospace';
    const dbVal = state.settings.refLevel - (i * state.settings.dbDiv);
    ctx.fillText(dbVal, w - 24, y - 3);
  }
  ctx.setLineDash([]); // Reset dashed lines

  if (!state.dataArray) return;

  // Apply visual adjustments: attenuation and LNA state
  const offsetDb = getOffsetDb();

  // 3. Render Max Hold Trace (Cyan)
  if (state.settings.maxHold && state.maxHoldArray) {
    ctx.strokeStyle = 'rgba(0, 255, 255, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();

    for (let i = 0; i < w; i++) {
      const freq = getFrequencyFromX(i, w);
      const dbVal = getDbForFreq(freq) + offsetDb;

      // Map dB to Y coordinate
      // top of screen is Ref Level, bottom of screen is Ref Level - (10 * dbDiv)
      const maxVal = state.settings.refLevel;
      const minVal = state.settings.refLevel - (divY * state.settings.dbDiv);
      const y = mapRange(dbVal, minVal, maxVal, h, 0);

      if (i === 0) ctx.moveTo(i, y);
      else ctx.lineTo(i, y);
    }
    ctx.stroke();
  }

  // 4. Render Live Spectrum Trace (Neon Green)
  ctx.strokeStyle = '#39ff14';
  ctx.lineWidth = 1.8;
  ctx.shadowBlur = 4;
  ctx.shadowColor = 'rgba(57, 255, 20, 0.5)';
  ctx.beginPath();

  for (let i = 0; i < w; i++) {
    const freq = getFrequencyFromX(i, w);
    const dbVal = getLiveDbForFreq(freq) + offsetDb;

    const maxVal = state.settings.refLevel;
    const minVal = state.settings.refLevel - (divY * state.settings.dbDiv);
    const y = mapRange(dbVal, minVal, maxVal, h, 0);

    if (i === 0) ctx.moveTo(i, y);
    else ctx.lineTo(i, y);
  }
  ctx.stroke();
  ctx.shadowBlur = 0; // Reset glows

  // 5. Draw Interactive/Active Marker
  if (state.marker.active) {
    // Recompute current coordinate values in case parameters changed
    const offsetFreq = state.marker.freq;
    const markerX = getXFromFrequency(offsetFreq, w);
    const markerDb = getLiveDbForFreq(offsetFreq) + offsetDb;

    const maxVal = state.settings.refLevel;
    const minVal = state.settings.refLevel - (divY * state.settings.dbDiv);
    const markerY = mapRange(markerDb, minVal, maxVal, h, 0);

    state.marker.x = markerX;
    state.marker.y = markerY;
    state.marker.db = markerDb;

    // Draw Marker Dot and Crosshairs
    ctx.strokeStyle = 'rgba(255, 255, 0, 0.4)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);

    // Vertical crosshair
    ctx.beginPath();
    ctx.moveTo(markerX, 0);
    ctx.lineTo(markerX, h);
    ctx.stroke();

    // Horizontal crosshair
    ctx.beginPath();
    ctx.moveTo(0, markerY);
    ctx.lineTo(w, markerY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw Triangle Cursor on Peak (▽)
    ctx.fillStyle = '#ffff00';
    ctx.beginPath();
    ctx.moveTo(markerX, markerY);
    ctx.lineTo(markerX - 6, markerY - 10);
    ctx.lineTo(markerX + 6, markerY - 10);
    ctx.closePath();
    ctx.fill();

    // Draw Label "1" or "T" on cursor
    ctx.fillStyle = '#000';
    ctx.font = 'bold 8px sans-serif';
    ctx.fillText("1", markerX - 2.5, markerY - 11);

    // Update marker label in HUD
    const freqString = formatFrequency(state.marker.freq);
    DOM.hudMarkerInfo.innerText = `▶ 1T ${freqString} ${state.marker.db.toFixed(1)}dB`;
  } else {
    // If no manual marker, track peak automatically on HUD
    const peak = getPeakFrequencyInfo();
    const freqString = formatFrequency(peak.freq);
    DOM.hudMarkerInfo.innerText = `▶ 1T ${freqString} ${(peak.db + offsetDb).toFixed(1)}dB`;
  }
}

// Maps coordinate x to actual frequency
function getFrequencyFromX(x, width) {
  const minF = state.settings.minFreq;
  const maxF = state.settings.maxFreq;

  if (state.settings.scale === 'linear') {
    return minF + (x / width) * (maxF - minF);
  } else {
    // Logarithmic mapping
    const minLog = Math.log10(minF);
    const maxLog = Math.log10(maxF);
    const val = minLog + (x / width) * (maxLog - minLog);
    return Math.pow(10, val);
  }
}

// Maps a frequency to canvas x pixel position
function getXFromFrequency(freq, width) {
  const minF = state.settings.minFreq;
  const maxF = state.settings.maxFreq;

  if (state.settings.scale === 'linear') {
    return ((freq - minF) / (maxF - minF)) * width;
  } else {
    const minLog = Math.log10(minF);
    const maxLog = Math.log10(maxF);
    const val = Math.log10(Math.max(freq, minF));
    return ((val - minLog) / (maxLog - minLog)) * width;
  }
}

// Gets the current live dB value from FFT array for a given frequency
function getLiveDbForFreq(freq) {
  if (!state.analyser || !state.dataArray) return -120;

  // Find index in FFT binary data
  const sampleRate = state.audioCtx.sampleRate;
  const fftSize = state.analyser.fftSize;
  const binFreq = sampleRate / fftSize;

  const floatIndex = freq / binFreq;
  const indexLow = Math.floor(floatIndex);
  const indexHigh = Math.ceil(floatIndex);

  if (indexHigh >= state.dataArray.length) {
    return state.dataArray[state.dataArray.length - 1];
  }

  // Linear interpolation between two closest FFT bin frequencies
  const valLow = state.dataArray[indexLow];
  const valHigh = state.dataArray[indexHigh];
  const weight = floatIndex - indexLow;

  return valLow + weight * (valHigh - valLow);
}

// Gets the current max hold dB value for a given frequency
function getDbForFreq(freq) {
  if (!state.analyser || !state.maxHoldArray) return -120;

  const sampleRate = state.audioCtx.sampleRate;
  const fftSize = state.analyser.fftSize;
  const binFreq = sampleRate / fftSize;

  const floatIndex = freq / binFreq;
  const indexLow = Math.floor(floatIndex);
  const indexHigh = Math.ceil(floatIndex);

  if (indexHigh >= state.maxHoldArray.length) {
    return state.maxHoldArray[state.maxHoldArray.length - 1];
  }

  const valLow = state.maxHoldArray[indexLow];
  const valHigh = state.maxHoldArray[indexHigh];
  const weight = floatIndex - indexLow;

  return valLow + weight * (valHigh - valLow);
}

// Find peak frequency in visible range
function getPeakFrequencyInfo() {
  if (!state.dataArray) return { freq: 1000, db: -120 };

  let peakDb = -Infinity;
  let peakFreq = 1000;

  const w = state.spectrumCanvas.width;
  for (let i = 0; i < w; i++) {
    const freq = getFrequencyFromX(i, w);
    const dbVal = getLiveDbForFreq(freq);
    if (dbVal > peakDb) {
      peakDb = dbVal;
      peakFreq = freq;
    }
  }
  return { freq: peakFreq, db: peakDb };
}

// Draw Waterfall display by scrolling pixels downward and painting new line
function drawWaterfall() {
  const ctx = state.waterfallCtx;
  const offCanvas = state.waterfallOffscreenCanvas;
  const offCtx = state.waterfallOffscreenCtx;

  const w = state.waterfallCanvas.width;
  const h = state.waterfallCanvas.height;
  const speed = Math.max(1, Math.round(state.settings.waterfallSpeed));

  // 1. Scroll existing waterfall buffer downward (nearest-neighbor integer shifts)
  offCtx.drawImage(offCanvas, 0, 0, w, h - speed, 0, speed, w, h - speed);

  // 2. Draw new row of pixels at the top of offscreen canvas
  const imgData = offCtx.createImageData(w, speed);
  const offsetDb = getOffsetDb();

  for (let x = 0; x < w; x++) {
    const freq = getFrequencyFromX(x, w);
    const dbVal = getLiveDbForFreq(freq) + offsetDb;

    // Map dB level to color palette
    // Normal audio range: -110dB (min) to -10dB (max)
    const color = getColorForDb(dbVal, -100, state.settings.refLevel, state.settings.palette);

    // Fill vertical block of size 'speed'
    for (let sy = 0; sy < speed; sy++) {
      const idx = (x + sy * w) * 4;
      imgData.data[idx] = color.r;
      imgData.data[idx + 1] = color.g;
      imgData.data[idx + 2] = color.b;
      imgData.data[idx + 3] = 255; // Solid opacity
    }
  }

  offCtx.putImageData(imgData, 0, 0);

  // 3. Draw offscreen canvas to visible waterfall
  ctx.drawImage(offCanvas, 0, 0);
}

// Waterfall dummy draw when no audio is active
function drawWaterfallDummy() {
  const ctx = state.waterfallCtx;
  const offCanvas = state.waterfallOffscreenCanvas;
  const offCtx = state.waterfallOffscreenCtx;

  const w = state.waterfallCanvas.width;
  const h = state.waterfallCanvas.height;
  const speed = Math.max(1, Math.round(state.settings.waterfallSpeed));

  offCtx.drawImage(offCanvas, 0, 0, w, h - speed, 0, speed, w, h - speed);

  const imgData = offCtx.createImageData(w, speed);
  for (let x = 0; x < w; x++) {
    const dbVal = -100 + (Math.random() * 8 - 4);
    const color = getColorForDb(dbVal, -100, state.settings.refLevel, state.settings.palette);

    for (let sy = 0; sy < speed; sy++) {
      const idx = (x + sy * w) * 4;
      imgData.data[idx] = color.r;
      imgData.data[idx + 1] = color.g;
      imgData.data[idx + 2] = color.b;
      imgData.data[idx + 3] = 255;
    }
  }
  offCtx.putImageData(imgData, 0, 0);
  ctx.drawImage(offCanvas, 0, 0);
}

// Color palettes for waterfall mappings
function getColorForDb(db, minDb, maxDb, palette) {
  // Normalize db to 0.0 - 1.0 range
  let norm = (db - minDb) / (maxDb - minDb);
  norm = Math.max(0, Math.min(1, norm)); // Clamp

  if (palette === 'rainbow') {
    // Rainbow palette: Blue (low) -> Cyan -> Green -> Yellow -> Orange -> Red (high)
    const h = (1.0 - norm) * 240; // Hue goes from 240 (blue) to 0 (red)
    return hslToRgb(h / 360, 1.0, norm * 0.4 + 0.1);
  } else if (palette === 'ironbow') {
    // Ironbow: Dark blue/purple -> red -> orange -> yellow -> white
    if (norm < 0.2) {
      return { r: Math.round(norm * 5 * 40), g: 0, b: Math.round(norm * 5 * 100) };
    } else if (norm < 0.4) {
      const subNorm = (norm - 0.2) * 5;
      return { r: Math.round(40 + subNorm * 180), g: 0, b: Math.round(100 - subNorm * 100) };
    } else if (norm < 0.7) {
      const subNorm = (norm - 0.4) * 3.33;
      return { r: 220, g: Math.round(subNorm * 150), b: 0 };
    } else if (norm < 0.9) {
      const subNorm = (norm - 0.7) * 5;
      return { r: Math.round(220 + subNorm * 35), g: Math.round(150 + subNorm * 105), b: Math.round(subNorm * 150) };
    } else {
      const subNorm = (norm - 0.9) * 10;
      return { r: 255, g: 255, b: Math.round(150 + subNorm * 105) };
    }
  } else if (palette === 'copper') {
    // Copper style: dark red-black -> copper brown -> orange -> white
    return {
      r: Math.round(norm * 255),
      g: Math.round(Math.pow(norm, 2) * 190),
      b: Math.round(Math.pow(norm, 4) * 150)
    };
  } else if (palette === 'ocean') {
    // Ocean: Dark blue -> teal -> cyan -> white
    return {
      r: Math.round(Math.pow(norm, 4) * 255),
      g: Math.round(norm * 200),
      b: Math.round(norm * 150 + 105)
    };
  } else {
    // Grayscale
    const val = Math.round(norm * 255);
    return { r: val, g: val, b: val };
  }
}

// Utility: HSL to RGB conversion
function hslToRgb(h, s, l) {
  let r, g, b;
  if (s === 0) {
    r = g = b = l; // achromatic
  } else {
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return {
    r: Math.round(r * 255),
    g: Math.round(g * 255),
    b: Math.round(b * 255)
  };
}

// Map value between range boundaries
function mapRange(value, inMin, inMax, outMin, outMax) {
  const norm = (value - inMin) / (inMax - inMin);
  const clamped = Math.max(0, Math.min(1, norm));
  return outMin + clamped * (outMax - outMin);
}

// Utility: frequency units conversion
function formatFrequency(freq) {
  if (freq >= 1000) {
    return (freq / 1000).toFixed(3) + "kHz";
  } else {
    return Math.round(freq) + "Hz";
  }
}

// --- tinySA HUD & Settings Update Helpers ---

function updateHUDLabels() {
  DOM.hudRefLevel.innerText = `${state.settings.refLevel} dBm`;
  DOM.hudLna.innerText = state.settings.lna ? "LNA ON" : "LNA OFF";
  DOM.hudLna.className = state.settings.lna ? "hud-item text-green bold" : "hud-item text-muted";

  DOM.hudDbDiv.innerText = `${state.settings.dbDiv} dB/`;
  DOM.hudStartFreq.innerText = `START ${formatFrequency(state.settings.minFreq)}`;
  DOM.hudStopFreq.innerText = `STOP ${formatFrequency(state.settings.maxFreq)}`;

  const span = state.settings.maxFreq - state.settings.minFreq;
  DOM.hudCenterSpan.innerText = `SPAN ${formatFrequency(span)}`;

  // Calculate simulated RBW and sweep time based on FFT size
  if (state.audioCtx) {
    const rbwHz = Math.round(state.audioCtx.sampleRate / state.settings.fftSize);
    DOM.hudRbw.innerText = `RBW: ${rbwHz}Hz`;
    DOM.hudVbw.innerText = `VBW: ${rbwHz}Hz`;
    // Simulated Sweep speed
    const sweepMs = Math.round(state.settings.fftSize * 1.5);
    DOM.hudSweep.innerText = `Sweep: ${sweepMs}ms`;
  }

  updatePhysicalGain();
}

// Toggles physical cosmetic themes
function updateDeviceTheme() {
  const theme = state.settings.theme;
  DOM.tinysaDevice.className = "tinysa-device";
  if (theme === 'light-gray') {
    DOM.tinysaDevice.classList.add('theme-light-gray');
  } else if (theme === 'gold-edition') {
    DOM.tinysaDevice.classList.add('theme-gold-edition');
  }
}

// --- Interactive Menus (tinySA touch-screen firmware UI) ---

// Toggle Touch Menu display on screen click
function handleScreenTap(event) {
  // If clicked inside the touchMenu container, do not handle as close event
  if (DOM.touchMenu.contains(event.target)) return;

  // Clicking screen places a marker or toggles the menu
  const specRect = DOM.spectrumCanvas.getBoundingClientRect();
  const clickX = event.clientX - specRect.left;
  const clickY = event.clientY - specRect.top;

  // Determine if clicking inside top spectrum canvas
  if (clickY >= 0 && clickY <= specRect.height && clickX >= 0 && clickX <= specRect.width) {
    // Left-click sets/moves the marker
    const scaleX = (clickX / specRect.width) * DOM.spectrumCanvas.width;
    const freq = getFrequencyFromX(scaleX, DOM.spectrumCanvas.width);
    const offsetDb = getOffsetDb();
    const db = getLiveDbForFreq(freq) + offsetDb;

    state.marker.active = true;
    state.marker.freq = freq;
    state.marker.db = db;
    state.marker.x = scaleX;
    state.marker.y = (clickY / specRect.height) * DOM.spectrumCanvas.height;

    // Trigger jog wheel rotate micro-animation
    rotateJogWheel();

    // Temporarily hide touch prompt
    DOM.touchPrompt.style.display = 'none';
  } else {
    // Clicking lower screen / waterfall toggles settings Menu
    toggleTouchMenu();
  }
}

// Slide-in touchscreen menu trigger
function toggleTouchMenu() {
  state.menu.active = !state.menu.active;
  if (state.menu.active) {
    DOM.touchMenu.classList.remove('hidden');
    state.menu.currentLevel = 'root';
    renderMenuList();
  } else {
    DOM.touchMenu.classList.add('hidden');
  }
}

// Build the vertical buttons list depending on menu level
function renderMenuList() {
  const menuList = DOM.menuList;
  menuList.innerHTML = "";

  const level = state.menu.currentLevel;

  if (level === 'root') {
    addMenuButton("FREQUENCY", () => navigateMenu('freq'));
    addMenuButton("AMPLITUDE", () => navigateMenu('amplitude'));
    addMenuButton("BANDWIDTH", () => navigateMenu('bw'));
    addMenuButton("DISPLAY", () => navigateMenu('display'));
    addMenuButton("MARKER", () => navigateMenu('marker'));
    addMenuButton("SIGNAL GEN", () => navigateMenu('gen'));
    addMenuButton("SYSTEM", () => navigateMenu('system'));
    addMenuButton("CLOSE", toggleTouchMenu, "back-btn");
  }

  else if (level === 'freq') {
    // Frequency submenus
    addMenuButton("SPAN: FULL", () => { setFrequencyRange(20, 20000); goBackMenu(); });
    addMenuButton("SPAN: BASS", () => { setFrequencyRange(20, 350); goBackMenu(); });
    addMenuButton("SPAN: VOCALS", () => { setFrequencyRange(100, 4000); goBackMenu(); });
    addMenuButton("SPAN: TREBLE", () => { setFrequencyRange(4000, 20000); goBackMenu(); });
    addMenuButton("BACK", goBackMenu, "back-btn");
  }

  else if (level === 'amplitude') {
    // Amplitude settings
    const activeScaleLabel = `SCALE: ${state.settings.scale.toUpperCase()}`;
    addMenuButton(activeScaleLabel, () => {
      state.settings.scale = state.settings.scale === 'log' ? 'linear' : 'log';
      renderMenuList();
    });

    addMenuButton(`REF LEVEL: ${state.settings.refLevel}dBm`, () => {
      // Rotate through: 10, 0, -10, -20, -30 dBm
      let ref = state.settings.refLevel - 10;
      if (ref < -40) ref = 10;
      state.settings.refLevel = ref;
      updateHUDLabels();
      renderMenuList();
    });

    addMenuButton(`DB/DIV: ${state.settings.dbDiv}dB`, () => {
      let div = state.settings.dbDiv === 10 ? 5 : (state.settings.dbDiv === 5 ? 15 : 10);
      state.settings.dbDiv = div;
      updateHUDLabels();
      renderMenuList();
    });



    addMenuButton(`LNA: ${state.settings.lna ? "ON" : "OFF"}`, () => {
      state.settings.lna = !state.settings.lna;
      updateHUDLabels();
      renderMenuList();
    });

    addMenuButton("BACK", goBackMenu, "back-btn");
  }

  else if (level === 'bw') {
    // FFT / RBW size adjustment
    const fftOptions = [256, 512, 1024, 2048, 4096, 8192, 16384];
    fftOptions.forEach(size => {
      const activeClass = state.settings.fftSize === size ? "active-item" : "";
      addMenuButton(`FFT / RBW: ${size}`, () => {
        state.settings.fftSize = size;
        if (state.analyser) {
          state.analyser.fftSize = size;
          initDataArrays();
        }
        updateHUDLabels();
        renderMenuList();
      }, activeClass);
    });

    addMenuButton("BACK", goBackMenu, "back-btn");
  }

  else if (level === 'display') {
    // Custom trace overlays and settings
    addMenuButton(`MAX HOLD: ${state.settings.maxHold ? "ON" : "OFF"}`, () => {
      state.settings.maxHold = !state.settings.maxHold;
      renderMenuList();
    });

    // Smoothing settings (audio changes filter)
    let currentSmoothingLabel = "SMOOTH: MED";
    if (state.settings.smoothing <= 0.1) currentSmoothingLabel = "SMOOTH: FAST";
    else if (state.settings.smoothing <= 0.3) currentSmoothingLabel = "SMOOTH: NORMAL";
    else if (state.settings.smoothing <= 0.6) currentSmoothingLabel = "SMOOTH: SMOOTH";
    else if (state.settings.smoothing <= 0.85) currentSmoothingLabel = "SMOOTH: DAMPED";
    else currentSmoothingLabel = "SMOOTH: SLOW";

    addMenuButton(currentSmoothingLabel, () => {
      let nextSmooth = 0.25;
      if (state.settings.smoothing <= 0.1) nextSmooth = 0.45;
      else if (state.settings.smoothing <= 0.3) nextSmooth = 0.75;
      else if (state.settings.smoothing <= 0.6) nextSmooth = 0.92;
      else if (state.settings.smoothing <= 0.85) nextSmooth = 0.02;
      else nextSmooth = 0.25;

      state.settings.smoothing = nextSmooth;
      if (state.analyser) {
        state.analyser.smoothingTimeConstant = nextSmooth;
      }
      renderMenuList();
    });

    addMenuButton(`PALETTE: ${state.settings.palette.toUpperCase()}`, () => {
      const pal = ['rainbow', 'ironbow', 'copper', 'ocean', 'grayscale'];
      let idx = pal.indexOf(state.settings.palette) + 1;
      if (idx >= pal.length) idx = 0;
      state.settings.palette = pal[idx];
      renderMenuList();
    });

    addMenuButton(`CRT OVERLAY: ${state.settings.scanlines ? "ON" : "OFF"}`, () => {
      state.settings.scanlines = !state.settings.scanlines;
      if (state.settings.scanlines) {
        DOM.crtScanlines.classList.remove('hidden');
      } else {
        DOM.crtScanlines.classList.add('hidden');
      }
      renderMenuList();
    });

    addMenuButton(`GLASS GLARE: ${state.settings.glare ? "ON" : "OFF"}`, () => {
      state.settings.glare = !state.settings.glare;
      if (state.settings.glare) {
        DOM.screenReflection.classList.remove('hidden');
      } else {
        DOM.screenReflection.classList.add('hidden');
      }
      renderMenuList();
    });

    addMenuButton("BACK", goBackMenu, "back-btn");
  }

  else if (level === 'marker') {
    // Clear and navigate active markers
    addMenuButton("PEAK TRACK", () => {
      const peak = getPeakFrequencyInfo();
      const offsetDb = getOffsetDb();

      state.marker.active = true;
      state.marker.freq = peak.freq;
      state.marker.db = peak.db + offsetDb;
      goBackMenu();
    });

    addMenuButton("CLEAR MARKER", () => {
      state.marker.active = false;
      goBackMenu();
    });

    addMenuButton("BACK", goBackMenu, "back-btn");
  }

  else if (level === 'gen') {
    // Controls for signal generator within screen menu
    addMenuButton(`OUTPUT: ${state.isGenActive ? "ON" : "OFF"}`, () => {
      toggleSignalGenerator();
      renderMenuList();
    });

    addMenuButton(`WAVE: ${state.settings.genWaveform.toUpperCase()}`, () => {
      const waves = ['sine', 'square', 'triangle', 'sawtooth', 'noise'];
      let idx = waves.indexOf(state.settings.genWaveform) + 1;
      if (idx >= waves.length) idx = 0;
      state.settings.genWaveform = waves[idx];
      if (state.isGenActive) startSignalGenerator();
      renderMenuList();
    });

    addMenuButton(`FREQ: ${formatFrequency(state.settings.genFrequency)}`, () => {
      const freqs = [100, 400, 1000, 2500, 5000, 10000, 15000];
      let idx = freqs.indexOf(state.settings.genFrequency);
      let nextIdx = idx + 1;
      if (nextIdx >= freqs.length || idx === -1) nextIdx = 0;
      state.settings.genFrequency = freqs[nextIdx];
      updateGenFrequency();
      renderMenuList();
    });

    addMenuButton(`SWEEP: ${state.isSweepActive ? "ON" : "OFF"}`, () => {
      toggleSweep();
      renderMenuList();
    });

    addMenuButton(`GEN LEVEL: ${state.settings.genVolume}%`, () => {
      const vols = [5, 10, 20, 50, 100];
      let idx = vols.indexOf(state.settings.genVolume);
      let nextIdx = idx + 1;
      if (nextIdx >= vols.length || idx === -1) nextIdx = 0;
      state.settings.genVolume = vols[nextIdx];
      updateGenVolume();
      renderMenuList();
    });

    addMenuButton("BACK", goBackMenu, "back-btn");
  }

  else if (level === 'system') {
    // System themes & monitor audio pass-through toggles
    let currentThemeLabel = "THEME: CHARCOAL";
    if (state.settings.theme === 'light-gray') currentThemeLabel = "THEME: GRAY";
    else if (state.settings.theme === 'gold-edition') currentThemeLabel = "THEME: GOLD";

    addMenuButton(currentThemeLabel, () => {
      const themes = ['charcoal', 'light-gray', 'gold-edition'];
      let idx = themes.indexOf(state.settings.theme) + 1;
      if (idx >= themes.length) idx = 0;
      state.settings.theme = themes[idx];
      updateDeviceTheme();
      renderMenuList();
    });

    addMenuButton(`MONITOR: ${state.settings.monitor ? "ON" : "OFF"}`, () => {
      state.settings.monitor = !state.settings.monitor;
      if (state.monitorNode) {
        state.monitorNode.gain.setValueAtTime(state.settings.monitor ? 1.0 : 0.0, state.audioCtx.currentTime);
      }
      renderMenuList();
    });

    addMenuButton("BACK", goBackMenu, "back-btn");
  }
}

// Adds button elements dynamically to virtual screen menu
function addMenuButton(text, callback, extraClass = "") {
  const btn = document.createElement('button');
  btn.className = `menu-btn ${extraClass}`;

  // Format long labels nicely
  if (text.includes(':')) {
    const parts = text.split(':');
    btn.innerHTML = `${parts[0]}: <span class="menu-btn-value">${parts[1]}</span>`;
  } else {
    btn.innerText = text;
  }

  btn.addEventListener('click', (e) => {
    e.stopPropagation(); // Avoid tap bubble events
    callback();
    rotateJogWheel();
  });

  DOM.menuList.appendChild(btn);
}

function navigateMenu(level) {
  state.menu.history.push(state.menu.currentLevel);
  state.menu.currentLevel = level;
  renderMenuList();
}

// Navigates back in menu structure
function goBackMenu() {
  if (state.menu.history.length > 0) {
    state.menu.currentLevel = state.menu.history.pop();
  } else {
    state.menu.currentLevel = 'root';
  }
  renderMenuList();
}

function setFrequencyRange(min, max) {
  state.settings.minFreq = min;
  state.settings.maxFreq = max;
  updateHUDLabels();
}

// --- Micro-Animations & Hardware Interaction ---

let wheelRotation = 0;
function rotateJogWheel() {
  wheelRotation += 30; // Rotate 30 deg on each notch trigger
  DOM.jogWheel.style.transform = `rotate(${wheelRotation}deg)`;
}

// Listen to mouse scroll over screen to simulate Jog Wheel fine tuning
function handleScreenScroll(event) {
  event.preventDefault();

  // Rotate wheel
  wheelRotation += event.deltaY > 0 ? 15 : -15;
  DOM.jogWheel.style.transform = `rotate(${wheelRotation}deg)`;

  if (state.isGenActive && state.settings.genWaveform !== 'noise' && !state.isSweepActive) {
    // Jog wheel fine-tunes generator frequency when active
    const delta = event.deltaY > 0 ? -20 : 20; // 20 Hz steps
    state.settings.genFrequency = Math.max(50, Math.min(18000, state.settings.genFrequency + delta));
    updateGenFrequency();
  } else {
    // If no gen active, jog wheel shifts spectrum reference level
    const change = event.deltaY > 0 ? -5 : 5;
    state.settings.refLevel = Math.max(-80, Math.min(20, state.settings.refLevel + change));
    updateHUDLabels();
  }
}

// --- Bind HTML Event Listeners ---

function setupEventListeners() {
  // Capture clicks on the interactive tinysaScreen
  DOM.tinysaScreen.addEventListener('click', handleScreenTap);
  DOM.tinysaScreen.addEventListener('wheel', handleScreenScroll);

  // Dashboard Action buttons
  DOM.btnStartCapture.addEventListener('click', startTabCapture);
  DOM.btnStartMic.addEventListener('click', startMicCapture);
  DOM.btnStopAudio.addEventListener('click', disconnectAudio);

  // File selection and playback event listeners
  DOM.audioFileInput.addEventListener('change', handleFileSelect);

  // YouTube downloader event listeners
  DOM.btnLoadYoutube.addEventListener('click', loadYoutubeAudio);
  DOM.youtubeUrlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      loadYoutubeAudio();
    }
  });

  DOM.btnPlayPause.addEventListener('click', togglePlayPause);
  DOM.btnRecordVideo.addEventListener('click', toggleRecording);

  DOM.fileProgress.addEventListener('mousedown', () => {
    isDraggingProgress = true;
  });
  DOM.fileProgress.addEventListener('touchstart', () => {
    isDraggingProgress = true;
  });

  DOM.fileProgress.addEventListener('input', () => {
    if (state.fileAudioElement && state.fileAudioElement.duration) {
      const newTime = (parseFloat(DOM.fileProgress.value) / 100) * state.fileAudioElement.duration;
      DOM.fileTime.innerText = `${formatTime(newTime)} / ${formatTime(state.fileAudioElement.duration)}`;
      state.fileAudioElement.currentTime = newTime;
    }
  });

  DOM.fileProgress.addEventListener('mouseup', () => {
    isDraggingProgress = false;
  });
  DOM.fileProgress.addEventListener('touchend', () => {
    isDraggingProgress = false;
  });

  // Clicking Power Switch toggles entire visualizer pause/resume state
  DOM.powerSwitch.addEventListener('click', () => {
    DOM.powerSwitch.classList.toggle('active');
    const isOn = DOM.powerSwitch.classList.contains('active');

    if (isOn) {
      DOM.tinysaScreen.classList.remove('power-off');
      resumeAudioContext();
      if (state.activeSourceType !== 'disconnected') {
        startVisualizerLoop();
      }
    } else {
      DOM.tinysaScreen.classList.add('power-off');
      disconnectAudio();
      if (state.audioCtx) {
        state.audioCtx.suspend();
      }
    }
    rotateJogWheel();
  });

  // Initialize screen splitter dragging
  initDragResizer();
}

// Draggable screen separator logic (Waterfall vs Spectrum split ratio)
function initDragResizer() {
  let isDragging = false;

  DOM.screenDivider.addEventListener('mousedown', (e) => {
    e.preventDefault();
    isDragging = true;
    document.body.style.cursor = 'ns-resize';
    document.body.style.userSelect = 'none';
  });

  DOM.screenDivider.addEventListener('touchstart', (e) => {
    isDragging = true;
  });

  window.addEventListener('mousemove', (e) => {
    if (!isDragging) return;

    const screenRect = DOM.tinysaScreen.getBoundingClientRect();
    let relativeY = e.clientY - screenRect.top;

    // Total simulator screen height is 480px. Give at least 80px to both canvases.
    const minHeight = 80;
    const maxHeight = screenRect.height - minHeight - 6; // 6px separator height
    relativeY = Math.max(minHeight, Math.min(maxHeight, relativeY));

    DOM.spectrumWrapper.style.height = `${relativeY}px`;
  });

  window.addEventListener('touchmove', (e) => {
    if (!isDragging || e.touches.length === 0) return;

    const screenRect = DOM.tinysaScreen.getBoundingClientRect();
    let relativeY = e.touches[0].clientY - screenRect.top;

    const minHeight = 80;
    const maxHeight = screenRect.height - minHeight - 6;
    relativeY = Math.max(minHeight, Math.min(maxHeight, relativeY));

    DOM.spectrumWrapper.style.height = `${relativeY}px`;
  });

  const endDrag = () => {
    if (!isDragging) return;
    isDragging = false;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';

    // Pixel-perfect refresh: adjust canvas attributes to match new client boundaries
    const specRect = DOM.spectrumCanvas.getBoundingClientRect();
    const waterRect = DOM.waterfallCanvas.getBoundingClientRect();

    // Resize spectrum canvas drawing buffer
    DOM.spectrumCanvas.width = specRect.width;
    DOM.spectrumCanvas.height = specRect.height;

    // Resize waterfall canvas drawing buffer while preserving history
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = state.waterfallOffscreenCanvas.width;
    tempCanvas.height = state.waterfallOffscreenCanvas.height;
    const tempCtx = tempCanvas.getContext('2d');
    tempCtx.drawImage(state.waterfallOffscreenCanvas, 0, 0);

    DOM.waterfallCanvas.width = waterRect.width;
    DOM.waterfallCanvas.height = waterRect.height;

    state.waterfallOffscreenCanvas.width = waterRect.width;
    state.waterfallOffscreenCanvas.height = waterRect.height;

    // Re-disable image smoothing as resize actions reset context properties
    disableWaterfallSmoothing();
    state.waterfallOffscreenCtx.imageSmoothingEnabled = false;
    state.waterfallOffscreenCtx.mozImageSmoothingEnabled = false;
    state.waterfallOffscreenCtx.webkitImageSmoothingEnabled = false;
    state.waterfallOffscreenCtx.msImageSmoothingEnabled = false;

    // Re-fill the history stretch
    state.waterfallOffscreenCtx.fillStyle = '#040808';
    state.waterfallOffscreenCtx.fillRect(0, 0, waterRect.width, waterRect.height);
    state.waterfallOffscreenCtx.drawImage(tempCanvas, 0, 0, tempCanvas.width, tempCanvas.height, 0, 0, waterRect.width, waterRect.height);

    // Refresh visual arrays
    initDataArrays();
    updateHUDLabels();
  };

  window.addEventListener('mouseup', endDrag);
  window.addEventListener('touchend', endDrag);
}
