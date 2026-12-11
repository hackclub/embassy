export type SongIntensity = "intro" | "groove" | "peak";

export type WrappedSong = {
  start: () => void;
  stop: () => void;
  setMuted: (muted: boolean) => void;
  setIntensity: (intensity: SongIntensity) => void;
  onBeat: (listener: (beat: number) => void) => () => void;
};

export const beatsPerMinute = 112;
const stepSeconds = 60 / beatsPerMinute / 4;
const stepsPerBar = 16;
const lookaheadSeconds = 0.12;
const schedulerIntervalMs = 25;
const masterVolume = 0.5;

const progression = [
  { chord: [57, 60, 64], bass: 33 },
  { chord: [53, 57, 60], bass: 29 },
  { chord: [55, 60, 64], bass: 36 },
  { chord: [55, 59, 62], bass: 31 }
];

const leadLine: (number | null)[] = [
  76, null, 74, 72, 74, null, 72, 69,
  72, null, 69, 72, 77, 76, 74, 72,
  79, null, 76, 74, 76, null, 72, 74,
  74, 76, 74, 71, 67, null, null, null
];

const filterCutoff: Record<SongIntensity, number> = { intro: 700, groove: 2600, peak: 5200 };

function frequencyOf(midiNote: number): number {
  return 440 * 2 ** ((midiNote - 69) / 12);
}

export function songStep(stepIndex: number, intensity: SongIntensity) {
  const barIndex = Math.floor(stepIndex / stepsPerBar) % progression.length;
  const stepInBar = stepIndex % stepsPerBar;
  const bar = progression[barIndex] ?? { chord: [57, 60, 64], bass: 33 };
  const root = bar.chord[0] ?? 57;
  const arpeggioTones = [...bar.chord, root + 12];
  const driving = intensity !== "intro";
  const leadIndex = barIndex * 8 + stepInBar / 2;
  return {
    beat: stepInBar % 4 === 0 ? Math.floor(stepIndex / 4) : null,
    barStart: stepInBar === 0,
    chord: bar.chord,
    bass: driving && stepInBar % 2 === 0 ? bar.bass + (stepInBar % 4 === 2 ? 12 : 0) : null,
    kick: driving && stepInBar % 4 === 0,
    hat: driving && stepInBar % 4 === 2,
    clap: intensity === "peak" && (stepInBar === 4 || stepInBar === 12),
    arpeggio: driving ? (arpeggioTones[stepInBar % arpeggioTones.length] ?? root) + 12 : null,
    lead: intensity === "peak" && stepInBar % 2 === 0 ? (leadLine[leadIndex] ?? null) : null
  };
}

function impulseResponse(audio: AudioContext): AudioBuffer {
  const length = Math.floor(audio.sampleRate * 2.2);
  const buffer = audio.createBuffer(2, length, audio.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const samples = buffer.getChannelData(channel);
    for (let position = 0; position < length; position += 1) {
      samples[position] = (Math.random() * 2 - 1) * (1 - position / length) ** 3;
    }
  }
  return buffer;
}

function noiseBuffer(audio: AudioContext): AudioBuffer {
  const buffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let position = 0; position < samples.length; position += 1) {
    samples[position] = Math.random() * 2 - 1;
  }
  return buffer;
}

type Graph = {
  audio: AudioContext;
  master: GainNode;
  dry: GainNode;
  padBus: GainNode;
  padFilter: BiquadFilterNode;
  reverbSend: GainNode;
  noise: AudioBuffer;
};

function buildGraph(audio: AudioContext): Graph {
  const compressor = audio.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.ratio.value = 4;
  compressor.connect(audio.destination);

  const master = audio.createGain();
  master.gain.value = 0.0001;
  master.connect(compressor);

  const dry = audio.createGain();
  dry.connect(master);

  const reverb = audio.createConvolver();
  reverb.buffer = impulseResponse(audio);
  const reverbReturn = audio.createGain();
  reverbReturn.gain.value = 0.35;
  reverb.connect(reverbReturn).connect(master);
  const reverbSend = audio.createGain();
  reverbSend.connect(reverb);

  const padFilter = audio.createBiquadFilter();
  padFilter.type = "lowpass";
  padFilter.frequency.value = filterCutoff.intro;
  padFilter.Q.value = 2;
  const padBus = audio.createGain();
  padFilter.connect(padBus);
  padBus.connect(dry);
  padBus.connect(reverbSend);

  return { audio, master, dry, padBus, padFilter, reverbSend, noise: noiseBuffer(audio) };
}

function voice(
  graph: Graph,
  output: AudioNode,
  type: OscillatorType,
  frequency: number,
  startTime: number,
  duration: number,
  peak: number,
  send = 0
) {
  const { audio } = graph;
  const oscillator = audio.createOscillator();
  const envelope = audio.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, startTime);
  envelope.gain.setValueAtTime(0.0001, startTime);
  envelope.gain.exponentialRampToValueAtTime(peak, startTime + Math.min(0.015, duration / 4));
  envelope.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
  oscillator.connect(envelope).connect(output);
  if (send > 0) {
    const sendGain = audio.createGain();
    sendGain.gain.value = send;
    envelope.connect(sendGain).connect(graph.reverbSend);
  }
  oscillator.start(startTime);
  oscillator.stop(startTime + duration + 0.05);
}

function kick(graph: Graph, startTime: number) {
  const { audio } = graph;
  const oscillator = audio.createOscillator();
  const envelope = audio.createGain();
  oscillator.frequency.setValueAtTime(150, startTime);
  oscillator.frequency.exponentialRampToValueAtTime(42, startTime + 0.11);
  envelope.gain.setValueAtTime(1, startTime);
  envelope.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.3);
  oscillator.connect(envelope).connect(graph.dry);
  oscillator.start(startTime);
  oscillator.stop(startTime + 0.35);
  // duck the pad on every kick for the pumping feel
  graph.padBus.gain.cancelScheduledValues(startTime);
  graph.padBus.gain.setValueAtTime(0.25, startTime);
  graph.padBus.gain.linearRampToValueAtTime(1, startTime + stepSeconds * 3);
}

function noiseHit(graph: Graph, startTime: number, filterType: BiquadFilterType, frequency: number, peak: number, duration: number) {
  const { audio } = graph;
  const source = audio.createBufferSource();
  const filter = audio.createBiquadFilter();
  const envelope = audio.createGain();
  source.buffer = graph.noise;
  filter.type = filterType;
  filter.frequency.value = frequency;
  envelope.gain.setValueAtTime(peak, startTime);
  envelope.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
  source.connect(filter).connect(envelope).connect(graph.dry);
  envelope.connect(graph.reverbSend);
  source.start(startTime);
  source.stop(startTime + duration + 0.02);
}

export function createWrappedSong(): WrappedSong {
  let graph: Graph | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let nextStepTime = 0;
  let stepIndex = 0;
  let intensity: SongIntensity = "intro";
  let muted = false;
  const listeners = new Set<(beat: number) => void>();
  const pendingBeats = new Set<ReturnType<typeof setTimeout>>();

  function scheduleStep(current: Graph, startTime: number) {
    const step = songStep(stepIndex, intensity);
    const barSeconds = stepSeconds * stepsPerBar;
    if (step.barStart) {
      for (const note of step.chord) {
        voice(current, current.padFilter, "sawtooth", frequencyOf(note), startTime, barSeconds, 0.05);
        voice(current, current.padFilter, "sawtooth", frequencyOf(note) * 1.006, startTime, barSeconds, 0.05);
        voice(current, current.padFilter, "triangle", frequencyOf(note - 12), startTime, barSeconds, 0.06);
      }
    }
    if (step.bass !== null) voice(current, current.dry, "sawtooth", frequencyOf(step.bass), startTime, stepSeconds * 1.8, 0.16);
    if (step.arpeggio !== null) voice(current, current.dry, "square", frequencyOf(step.arpeggio), startTime, stepSeconds * 0.9, 0.03, 0.6);
    if (step.lead !== null) {
      voice(current, current.dry, "sawtooth", frequencyOf(step.lead), startTime, stepSeconds * 2.2, 0.07, 0.8);
      voice(current, current.dry, "square", frequencyOf(step.lead + 12), startTime, stepSeconds * 2.2, 0.025, 0.8);
    }
    if (step.kick) kick(current, startTime);
    if (step.hat) noiseHit(current, startTime, "highpass", 8000, 0.12, 0.05);
    if (step.clap) noiseHit(current, startTime, "bandpass", 1500, 0.5, 0.18);
    if (step.beat !== null && listeners.size > 0) {
      const beat = step.beat;
      const delayMs = Math.max(0, (startTime - current.audio.currentTime) * 1000);
      const handle = setTimeout(() => {
        pendingBeats.delete(handle);
        for (const listener of listeners) listener(beat);
      }, delayMs);
      pendingBeats.add(handle);
    }
  }

  function tick() {
    if (!graph) return;
    while (nextStepTime < graph.audio.currentTime + lookaheadSeconds) {
      scheduleStep(graph, nextStepTime);
      nextStepTime += stepSeconds;
      stepIndex += 1;
    }
  }

  function rampMaster(target: number, seconds: number) {
    if (!graph) return;
    const { audio, master } = graph;
    master.gain.cancelScheduledValues(audio.currentTime);
    master.gain.setValueAtTime(Math.max(master.gain.value, 0.0001), audio.currentTime);
    master.gain.exponentialRampToValueAtTime(Math.max(target, 0.0001), audio.currentTime + seconds);
  }

  return {
    start() {
      if (timer) return;
      if (!graph) graph = buildGraph(new AudioContext());
      void graph.audio.resume();
      rampMaster(muted ? 0 : masterVolume, 1.2);
      stepIndex = 0;
      nextStepTime = graph.audio.currentTime + 0.05;
      tick();
      timer = setInterval(tick, schedulerIntervalMs);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
      for (const handle of pendingBeats) clearTimeout(handle);
      pendingBeats.clear();
      rampMaster(0, 0.4);
      const closing = graph;
      graph = null;
      if (closing) setTimeout(() => void closing.audio.close(), 500);
    },
    setMuted(next) {
      muted = next;
      rampMaster(muted ? 0 : masterVolume, 0.3);
    },
    setIntensity(next) {
      intensity = next;
      if (!graph) return;
      const { audio, padFilter } = graph;
      padFilter.frequency.cancelScheduledValues(audio.currentTime);
      padFilter.frequency.setValueAtTime(padFilter.frequency.value, audio.currentTime);
      padFilter.frequency.exponentialRampToValueAtTime(filterCutoff[next], audio.currentTime + 1.5);
    },
    onBeat(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
