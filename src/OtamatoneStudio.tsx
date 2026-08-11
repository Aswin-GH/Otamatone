"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type AudioKit = {
  context: AudioContext;
  oscillator: OscillatorNode;
  gain: GainNode;
  filter: BiquadFilterNode;
  master: GainNode;
  recorderOutput: MediaStreamAudioDestinationNode;
};

const RAAGAS = {
  Mohanam: [0, 2, 4, 7, 9, 12],
  Shankarabharanam: [0, 2, 4, 5, 7, 9, 11, 12],
  Kalyani: [0, 2, 4, 6, 7, 9, 11, 12],
  Kharaharapriya: [0, 2, 3, 5, 7, 9, 10, 12],
  Hindolam: [0, 3, 5, 8, 10, 12],
  Malahari: [0, 1, 4, 5, 7, 8, 12],
} as const;

const RAGA_INFO: Record<keyof typeof RAAGAS, { family: string; arohanam: string; avarohanam: string }> = {
  Mohanam: { family: "Audava janya · Harikambhoji 28", arohanam: "S R₂ G₃ P D₂ Ṡ", avarohanam: "Ṡ D₂ P G₃ R₂ S" },
  Shankarabharanam: { family: "Melakarta 29 · Bāṇa chakra", arohanam: "S R₂ G₃ M₁ P D₂ N₃ Ṡ", avarohanam: "Ṡ N₃ D₂ P M₁ G₃ R₂ S" },
  Kalyani: { family: "Melakarta 65 · Rudra chakra", arohanam: "S R₂ G₃ M₂ P D₂ N₃ Ṡ", avarohanam: "Ṡ N₃ D₂ P M₂ G₃ R₂ S" },
  Kharaharapriya: { family: "Melakarta 22 · Veda chakra", arohanam: "S R₂ G₂ M₁ P D₂ N₂ Ṡ", avarohanam: "Ṡ N₂ D₂ P M₁ G₂ R₂ S" },
  Hindolam: { family: "Audava janya · Natabhairavi 20", arohanam: "S G₂ M₁ D₁ N₂ Ṡ", avarohanam: "Ṡ N₂ D₁ M₁ G₂ S" },
  Malahari: { family: "Janya · Mayamalavagowla 15", arohanam: "S R₁ M₁ P D₁ Ṡ", avarohanam: "Ṡ D₁ P M₁ G₃ R₁ S" },
};

const SWARA_AT: Record<number, string> = { 0:"S", 1:"R₁", 2:"R₂", 3:"G₂", 4:"G₃", 5:"M₁", 6:"M₂", 7:"P", 8:"D₁", 9:"D₂", 10:"N₂", 11:"N₃", 12:"Ṡ" };
const TAALAS = {
  Adi: ["L", "D", "D"],
  Rupaka: ["D", "L"],
  Triputa: ["L", "D", "D"],
  Jhampa: ["L", "A", "D"],
  Eka: ["L"],
} as const;
const JAATI = { Tisra: 3, Chatusra: 4, Khanda: 5, Misra: 7, Sankeerna: 9 } as const;
type BeatKind = "clap" | "wave" | "count";
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const PIECES = [
  { title:"Lambodara Lakumikara", kind:"Geetham", raga:"Malahari", taala:"Rupaka", bpm:72, notes:[0,1,5,4,1,0,1,0,8,7,5,4,1,0,1,5,7,8,12,8,7,5,4,1,0] },
  { title:"Sri Gananatha", kind:"Geetham", raga:"Malahari", taala:"Rupaka", bpm:68, notes:[7,5,4,1,0,1,4,5,7,8,7,5,4,1,0,1,5,7,5,4,1,0] },
  { title:"Ninnukori", kind:"Varnam", raga:"Mohanam", taala:"Adi", bpm:84, notes:[16,16,14,14,16,14,12,14,12,12,9,9,12,14,16,16,19,16,14,14,12,14,12,9,12] },
  { title:"Vanajakshi", kind:"Varnam", raga:"Kalyani", taala:"Adi", bpm:78, notes:[17,16,14,12,11,9,11,12,16,14,12,12,11,11,9,7,16,16,21,21,19,17,16,14,12] },
] as const;

function frequencyFromPitch(semitones: number, tonic: number) {
  return tonic * 2 ** (semitones / 12);
}

function swaraLabel(semitones: number) {
  const pitchClass = ((Math.round(semitones) % 12) + 12) % 12;
  const octave = Math.floor(Math.round(semitones) / 12);
  const base = SWARA_AT[pitchClass];
  if (octave < 0) return `${base}̣`;
  if (octave === 0) return base;
  return `${base}${"̇".repeat(octave)}`;
}

export default function OtamatoneStudio() {
  const audio = useRef<AudioKit | null>(null);
  const notePointer = useRef<number | null>(null);
  const mouthPointer = useRef<number | null>(null);
  const metronomeTimer = useRef<number | null>(null);
  const autoplayTimer = useRef<number | null>(null);
  const recordTimer = useRef<number | null>(null);
  const rangeFrame = useRef<number | null>(null);
  const rangeOffsetRef = useRef(12);
  const rawPositionRef = useRef(0.44);
  const edgePositionRef = useRef(0.44);
  const edgeSince = useRef(0);
  const edgeDirection = useRef(0);
  const lastFrameTime = useRef(0);
  const beatRef = useRef(0);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [mouthOpen, setMouthOpen] = useState(false);
  const [position, setPosition] = useState(0.44);
  const [raga, setRaga] = useState<keyof typeof RAAGAS>("Mohanam");
  const [tonic, setTonic] = useState(261.63);
  const [taala, setTaala] = useState<keyof typeof TAALAS>("Adi");
  const [jaati, setJaati] = useState<keyof typeof JAATI>("Chatusra");
  const [bpm, setBpm] = useState(72);
  const [metroOn, setMetroOn] = useState(false);
  const [beat, setBeat] = useState(0);
  const [snap, setSnap] = useState(true);
  const [pieceIndex, setPieceIndex] = useState(0);
  const [autoplaying, setAutoplaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [rangeOffset, setRangeOffset] = useState(12);
  const [edgeScrolling, setEdgeScrolling] = useState<"low" | "high" | null>(null);
  const [installOpen, setInstallOpen] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);

  const ragaNotes = useMemo(() => RAAGAS[raga], [raga]);
  const beatSequence = useMemo(() => {
    const sequence: { kind: BeatKind; anga: string }[] = [];
    TAALAS[taala].forEach((anga) => {
      if (anga === "L") {
        sequence.push({ kind: "clap", anga: "laghu" });
        for (let index = 1; index < JAATI[jaati]; index += 1) sequence.push({ kind: "count", anga: "laghu" });
      } else if (anga === "D") {
        sequence.push({ kind: "clap", anga: "drutam" }, { kind: "wave", anga: "drutam" });
      } else sequence.push({ kind: "clap", anga: "anudrutam" });
    });
    return sequence;
  }, [taala, jaati]);
  const cycleBeats = beatSequence.length;
  const visibleMarks = useMemo(() => {
    const low = rangeOffset - 12;
    const high = low + 24;
    const notes: number[] = [];
    for (let octave = -1; octave <= 3; octave += 1) {
      ragaNotes.forEach((note) => {
        const semitone = note === 12 ? (octave + 1) * 12 : octave * 12 + note;
        if (semitone >= low - .01 && semitone <= high + .01 && !notes.includes(semitone)) notes.push(semitone);
      });
    }
    return notes.sort((a, b) => a - b);
  }, [ragaNotes, rangeOffset]);

  const updateRange = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(24, next));
    rangeOffsetRef.current = clamped;
    setRangeOffset(clamped);
  }, []);

  const soundPitch = useCallback((localPosition: number, offset = rangeOffsetRef.current, glide = .012) => {
    if (!audio.current) return;
    const semitones = offset - 12 + localPosition * 24;
    audio.current.oscillator.frequency.setTargetAtTime(frequencyFromPitch(semitones, tonic), audio.current.context.currentTime, glide);
  }, [tonic]);

  const startAudio = useCallback(async () => {
    if (!audio.current) {
      const context = new AudioContext();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const filter = context.createBiquadFilter();
      const master = context.createGain();
      const recorderOutput = context.createMediaStreamDestination();
      oscillator.type = "sawtooth";
      gain.gain.value = 0;
      filter.type = "lowpass";
      filter.frequency.value = 950;
      filter.Q.value = 4.5;
      master.gain.value = 0.42;
      oscillator.connect(gain).connect(filter).connect(master);
      master.connect(context.destination);
      master.connect(recorderOutput);
      oscillator.start();
      audio.current = { context, oscillator, gain, filter, master, recorderOutput };
    }
    await audio.current.context.resume();
    setReady(true);
  }, []);

  const setNoteFromPointer = useCallback((clientY: number, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    const edgePosition = 1 - (clientY - rect.top) / rect.height;
    const raw = Math.min(1, Math.max(0, edgePosition));
    edgePositionRef.current = edgePosition;
    rawPositionRef.current = raw;
    let next = raw;
    if (snap) {
      const semitone = rangeOffsetRef.current - 12 + raw * 24;
      const allowed: number[] = [];
      for (let octave = -1; octave <= 3; octave += 1) ragaNotes.forEach((note) => allowed.push(note === 12 ? (octave + 1) * 12 : octave * 12 + note));
      const nearest = allowed.reduce((best, note) => Math.abs(note - semitone) < Math.abs(best - semitone) ? note : best, allowed[0]);
      next = Math.max(0, Math.min(1, (nearest - (rangeOffsetRef.current - 12)) / 24));
    }
    setPosition(next);
    soundPitch(next);
  }, [ragaNotes, snap, soundPitch]);

  const stopRangeScroll = useCallback(() => {
    if (rangeFrame.current) cancelAnimationFrame(rangeFrame.current);
    rangeFrame.current = null;
    edgeDirection.current = 0;
    edgeSince.current = 0;
    lastFrameTime.current = 0;
    setEdgeScrolling(null);
  }, []);

  function runRangeScroll(time: number) {
    if (notePointer.current === null) { stopRangeScroll(); return; }
    const raw = rawPositionRef.current;
    const edgePosition = edgePositionRef.current;
    const direction = edgePosition > 1.015 ? 1 : edgePosition < -.015 ? -1 : 0;
    if (direction !== edgeDirection.current) {
      edgeDirection.current = direction;
      edgeSince.current = time;
      setEdgeScrolling(null);
    }
    if (direction && time - edgeSince.current >= 180) {
      const depth = Math.min(1, direction > 0 ? (edgePosition - 1.015) / .09 : (-.015 - edgePosition) / .09);
      const dt = lastFrameTime.current ? Math.min(.05, (time - lastFrameTime.current) / 1000) : 0;
      const nextOffset = Math.max(0, Math.min(24, rangeOffsetRef.current + direction * (2.5 + depth * 9.5) * dt));
      updateRange(nextOffset);
      setPosition(raw);
      soundPitch(raw, nextOffset, .018);
      setEdgeScrolling(direction > 0 ? "high" : "low");
    }
    lastFrameTime.current = time;
    rangeFrame.current = requestAnimationFrame(runRangeScroll);
  }

  const noteDown = async (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const ribbon = event.currentTarget;
    const { pointerId, clientY } = event;
    await startAudio();
    notePointer.current = pointerId;
    ribbon.setPointerCapture(pointerId);
    setNoteFromPointer(clientY, ribbon);
    setPlaying(true);
    audio.current?.gain.gain.setTargetAtTime(0.48, audio.current.context.currentTime, 0.018);
    stopRangeScroll();
    rangeFrame.current = requestAnimationFrame(runRangeScroll);
  };

  const noteMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (notePointer.current === event.pointerId) setNoteFromPointer(event.clientY, event.currentTarget);
  };

  const noteUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (notePointer.current !== event.pointerId) return;
    notePointer.current = null;
    stopRangeScroll();
    setPlaying(false);
    audio.current?.gain.gain.setTargetAtTime(0, audio.current.context.currentTime, 0.045);
  };

  const mouthDown = async (event: React.PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    const mouth = event.currentTarget;
    const { pointerId } = event;
    await startAudio();
    mouthPointer.current = pointerId;
    mouth.setPointerCapture(pointerId);
    setMouthOpen(true);
    if (audio.current) audio.current.filter.frequency.setTargetAtTime(2600, audio.current.context.currentTime, 0.035);
  };

  const mouthUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (mouthPointer.current !== event.pointerId) return;
    mouthPointer.current = null;
    setMouthOpen(false);
    if (audio.current) audio.current.filter.frequency.setTargetAtTime(720, audio.current.context.currentTime, 0.055);
  };

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
      navigator.serviceWorker.getRegistrations().then((registrations) => registrations.forEach((registration) => registration.unregister()));
      return;
    }
    navigator.serviceWorker.register("./sw.js").catch(() => undefined);
  }, []);

  useEffect(() => {
    const standaloneQuery = matchMedia("(display-mode: standalone)");
    const checkStandalone = () => setIsStandalone(standaloneQuery.matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    const capturePrompt = (event: Event) => { event.preventDefault(); setInstallPrompt(event as InstallPromptEvent); };
    checkStandalone();
    standaloneQuery.addEventListener("change", checkStandalone);
    window.addEventListener("beforeinstallprompt", capturePrompt);
    window.addEventListener("appinstalled", checkStandalone);
    return () => {
      standaloneQuery.removeEventListener("change", checkStandalone);
      window.removeEventListener("beforeinstallprompt", capturePrompt);
      window.removeEventListener("appinstalled", checkStandalone);
    };
  }, []);

  useEffect(() => {
    if (!metroOn || !ready || !audio.current) {
      if (metronomeTimer.current) window.clearInterval(metronomeTimer.current);
      metronomeTimer.current = null;
      return;
    }
    const pulseMs = 60000 / bpm;
    const tick = () => {
      const kit = audio.current;
      if (!kit) return;
      const beatIndex = beatRef.current % cycleBeats;
      const current = beatSequence[beatIndex];
      const osc = kit.context.createOscillator();
      const gain = kit.context.createGain();
      osc.type = current.kind === "wave" ? "sine" : current.kind === "count" ? "triangle" : "square";
      osc.frequency.setValueAtTime(current.kind === "clap" ? 980 : current.kind === "wave" ? 620 : 760, kit.context.currentTime);
      if (current.kind === "wave") osc.frequency.exponentialRampToValueAtTime(390, kit.context.currentTime + .16);
      gain.gain.setValueAtTime(current.kind === "clap" ? .2 : current.kind === "wave" ? .13 : .09, kit.context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, kit.context.currentTime + (current.kind === "wave" ? .18 : .055));
      osc.connect(gain).connect(kit.master);
      osc.start();
      osc.stop(kit.context.currentTime + (current.kind === "wave" ? .2 : .06));
      setBeat(beatIndex);
      beatRef.current = (beatIndex + 1) % cycleBeats;
    };
    tick();
    metronomeTimer.current = window.setInterval(tick, pulseMs);
    return () => {
      if (metronomeTimer.current) window.clearInterval(metronomeTimer.current);
      metronomeTimer.current = null;
    };
  }, [beatSequence, bpm, cycleBeats, metroOn, ready]);

  const toggleMetro = async () => {
    await startAudio();
    beatRef.current = 0;
    setBeat(0);
    setMetroOn((value) => !value);
  };

  const stopAutoplay = useCallback(() => {
    if (autoplayTimer.current) window.clearTimeout(autoplayTimer.current);
    autoplayTimer.current = null;
    setAutoplaying(false);
    setPlaying(false);
    if (audio.current) audio.current.gain.gain.setTargetAtTime(0, audio.current.context.currentTime, 0.025);
  }, []);

  const toggleAutoplay = async () => {
    if (autoplaying) { stopAutoplay(); return; }
    await startAudio();
    const piece = PIECES[pieceIndex];
    setRaga(piece.raga);
    setTaala(piece.taala);
    setBpm(piece.bpm);
    updateRange(12);
    setAutoplaying(true);
    let index = 0;
    const noteLength = 60000 / piece.bpm / 2;
    const playNext = () => {
      const kit = audio.current;
      if (!kit || index >= piece.notes.length) { stopAutoplay(); return; }
      const semitone = piece.notes[index++];
      const nextPosition = Math.max(0, Math.min(1, semitone / 24));
      setPosition(nextPosition);
      setPlaying(true);
      kit.oscillator.frequency.setTargetAtTime(tonic * 2 ** (semitone / 12), kit.context.currentTime, .02);
      kit.gain.gain.setTargetAtTime(.38, kit.context.currentTime, .012);
      kit.gain.gain.setTargetAtTime(.06, kit.context.currentTime + noteLength / 1000 * .78, .025);
      autoplayTimer.current = window.setTimeout(playNext, noteLength);
    };
    playNext();
  };

  const startRecording = async () => {
    await startAudio();
    if (!audio.current || recording || !window.MediaRecorder) return;
    if (recordingUrl) URL.revokeObjectURL(recordingUrl);
    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(audio.current.recorderOutput.stream);
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = () => {
      setRecordingUrl(URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType || "audio/webm" })));
      setRecording(false);
    };
    setRecording(true);
    setRecordSeconds(0);
    recorder.start();
    let seconds = 0;
    recordTimer.current = window.setInterval(() => {
      seconds += 1;
      setRecordSeconds(seconds);
      if (seconds >= 20) {
        if (recordTimer.current) window.clearInterval(recordTimer.current);
        recordTimer.current = null;
        recorder.stop();
      }
    }, 1000);
  };

  const activeSemitones = rangeOffset - 12 + position * 24;
  const activeHz = frequencyFromPitch(activeSemitones, tonic);

  const setRangeFromPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    const track = event.currentTarget;
    const rect = track.getBoundingClientRect();
    const ratio = 1 - Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    updateRange(ratio * 24);
    soundPitch(position, ratio * 24, .06);
  };

  const requestInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") setInstallOpen(false);
    setInstallPrompt(null);
  };

  return (
    <main className="studio-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">o</span><span>OTO</span><em>play</em></div>
        <p>touch • glide • sing</p>
        <div className="header-actions">{!isStandalone && <button className="install-pill" onClick={() => setInstallOpen(true)}>↓ Install app</button>}<button className={`audio-status ${ready ? "live" : ""}`} onClick={startAudio}><span />{ready ? "Audio ready" : "Tap for sound"}</button></div>
      </header>

      <section className="workspace">
        <aside className="panel raga-panel">
          <div className="eyebrow">Melody guide</div>
          <h2>Rāga</h2>
          <label>Rāga<select value={raga} onChange={(e) => setRaga(e.target.value as keyof typeof RAAGAS)}>{Object.keys(RAAGAS).map((item) => <option key={item}>{item}</option>)}</select></label>
          <label>Śruti<select value={tonic} onChange={(e) => setTonic(Number(e.target.value))}><option value="261.63">C · 1 kattai</option><option value="277.18">C♯ · 1½ kattai</option><option value="293.66">D · 2 kattai</option><option value="311.13">D♯ · 2½ kattai</option><option value="329.63">E · 3 kattai</option><option value="349.23">F · 4 kattai</option><option value="392">G · 5 kattai</option></select></label>
          <div className="swara-row">{ragaNotes.map((note) => <span key={note}>{SWARA_AT[note]}</span>)}</div>
          <div className="raga-facts"><b>{RAGA_INFO[raga].family}</b><span><i>↑</i>{RAGA_INFO[raga].arohanam}</span><span><i>↓</i>{RAGA_INFO[raga].avarohanam}</span></div>
          <button className={`toggle-row ${snap ? "active" : ""}`} onClick={() => setSnap(!snap)}><span><b>Pitch assist</b><small>Snap to rāga swaras</small></span><i /></button>
          <div className="tip"><span>✦</span><p><b>Playing tip</b>Use one finger on the ribbon and another on the mouth for expression.</p></div>
        </aside>

        <section className="instrument-stage" aria-label="Playable Otamatone">
          <div className="halo" />
          <div className="pitch-range-control">
            <span>HIGH</span>
            <div className="range-track" role="slider" aria-label="Pitch range" aria-valuemin={0} aria-valuemax={24} aria-valuenow={Math.round(rangeOffset)} tabIndex={0} onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); setRangeFromPointer(event); }} onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) setRangeFromPointer(event); }} onKeyDown={(event) => { if (event.key === "ArrowUp") updateRange(rangeOffset + 1); if (event.key === "ArrowDown") updateRange(rangeOffset - 1); }}>
              {[0, 1, 2, 3].map((item) => <i key={item} />)}
              <b style={{ bottom: `${(rangeOffset / 24) * 50}%` }} />
            </div>
            <span>LOW</span>
            <button onClick={() => { updateRange(12); soundPitch(position, 12, .06); }}>DEFAULT</button>
          </div>
          <div className={`otamatone ${playing ? "is-playing" : ""}`}>
            <div className="antenna"><span /></div>
            <div className="stem">
              <div className={`scroll-cap cap-high ${edgeScrolling === "high" ? "active" : ""}`}><span>↑ HIGHER</span></div>
              <div className="ribbon" onPointerDown={noteDown} onPointerMove={noteMove} onPointerUp={noteUp} onPointerCancel={noteUp} aria-label="Pitch ribbon">
                {visibleMarks.map((note) => <div className="note-mark" key={note} style={{ bottom: `${((note - (rangeOffset - 12)) / 24) * 100}%` }}><span>{swaraLabel(note)}</span></div>)}
                <div className="finger-position" style={{ bottom: `calc(${position * 100}% - 9px)` }} />
              </div>
              <div className={`scroll-cap cap-low ${edgeScrolling === "low" ? "active" : ""}`}><span>↓ LOWER</span></div>
            </div>
            <div className="head">
              <div className="eye left" /><div className="eye right" />
              <button className={`mouth ${mouthOpen ? "open" : ""}`} onPointerDown={mouthDown} onPointerUp={mouthUp} onPointerCancel={mouthUp} aria-label="Hold to open the mouth"><span /></button>
            </div>
          </div>
          <div className="now-playing"><span className={playing ? "pulse" : ""} /><div><small>{swaraLabel(activeSemitones)} · {rangeOffset < 8 ? "LOW–MID" : rangeOffset > 16 ? "MID–HIGH" : "DEFAULT"}</small><b>{activeHz.toFixed(1)} Hz</b></div><strong>{playing ? "♪" : "–"}</strong></div>
          <div className="record-row"><button className={recording ? "recording" : ""} onClick={startRecording} disabled={recording}><i />{recording ? `Recording ${recordSeconds}s / 20s` : "Record 20 seconds"}</button>{recordingUrl && <div className="latest-take"><span>Latest take</span><audio src={recordingUrl} controls preload="metadata" /><a href={recordingUrl} download="otoplay-session.webm">↓</a></div>}</div>
          <p className="gesture-hint"><span>↕</span> Hold an edge to extend range <i /> <span>◉</span> Hold mouth for wah</p>
        </section>

        <div className="right-stack">
        <aside className="panel practice-panel">
          <div><div className="eyebrow">Guided repertoire</div><h2>Practice Library</h2></div>
          <select aria-label="Select practice piece" value={pieceIndex} onChange={(e) => { stopAutoplay(); setPieceIndex(Number(e.target.value)); }}>{PIECES.map((piece, index) => <option value={index} key={piece.title}>{piece.kind} · {piece.title}</option>)}</select>
          <div className="practice-meta"><span>{PIECES[pieceIndex].raga}</span><i />{PIECES[pieceIndex].taala} tāla <i /> {PIECES[pieceIndex].bpm} BPM</div>
          <button onClick={toggleAutoplay}>{autoplaying ? "■ Stop phrase" : "▶ Autoplay phrase"}</button>
        </aside>
        <aside className="panel rhythm-panel">
          <div className="eyebrow">Rhythm studio</div>
          <h2>Tāla</h2>
          <div className="tempo"><button onClick={() => setBpm(Math.max(30, bpm - 1))}>−</button><div><b>{bpm}</b><small>BPM · AKSHARA</small></div><button onClick={() => setBpm(Math.min(240, bpm + 1))}>＋</button></div>
          <input className="range" type="range" min="30" max="240" value={bpm} onChange={(e) => setBpm(Number(e.target.value))} aria-label="Tempo" />
          <div className="two-col"><label>Tāla<select value={taala} onChange={(e) => setTaala(e.target.value as keyof typeof TAALAS)}>{Object.keys(TAALAS).map((item) => <option key={item}>{item}</option>)}</select></label><label>Jāti<select value={jaati} onChange={(e) => setJaati(e.target.value as keyof typeof JAATI)}>{Object.keys(JAATI).map((item) => <option key={item}>{item}</option>)}</select></label></div>
          <div className="cycle-dots" aria-label={`Beat ${beat + 1} of ${cycleBeats}`}>{beatSequence.map((item, index) => <i className={`${item.kind} ${metroOn && index === beat ? "active" : ""}`} title={`${item.anga}: ${item.kind}`} key={index}>{index + 1}</i>)}</div>
          <div className="beat-legend"><span><i className="clap" />Clap</span><span><i className="wave" />Wave</span><span><i className="count" />Finger count</span></div>
          <button className={`metro-button ${metroOn ? "active" : ""}`} onClick={toggleMetro}><span>{metroOn ? "■" : "▶"}</span>{metroOn ? "Stop metronome" : "Start metronome"}</button>
          <p className="cycle-label">{cycleBeats} aksharas · one pulse per akshara</p>
        </aside>
        </div>
      </section>
      {installOpen && !isStandalone && <div className="install-overlay" role="dialog" aria-modal="true" aria-labelledby="install-title" onPointerDown={(event) => { if (event.target === event.currentTarget) setInstallOpen(false); }}><div className="install-card"><button className="install-close" onClick={() => setInstallOpen(false)} aria-label="Close">×</button><div className="install-icon">o</div><div className="eyebrow">Take OTOplay with you</div><h2 id="install-title">Install the instrument</h2><p>It opens full-screen from your home screen and keeps its core instrument available after the first online visit.</p>{installPrompt && <button className="install-primary" onClick={requestInstall}>Install OTOplay on this device</button>}<div className="install-platforms"><section><h3>Android · Chrome</h3><ol><li>Open Chrome’s <b>⋮</b> menu.</li><li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li><li>Choose <b>Install</b> to confirm.</li><li>Open OTOplay from your home screen.</li></ol></section><section><h3>iPhone / iPad · Safari</h3><ol><li>Tap Safari’s <b>Share</b> button.</li><li>Choose <b>Add to Home Screen</b>.</li><li>Turn on <b>Open as Web App</b>, then tap <b>Add</b>.</li></ol></section></div><small>If Android does not show “Install app,” reload once in Chrome and use “Add to Home screen.” The install pill is hidden automatically inside the installed app.</small></div></div>}
      <footer><span>Built for curious fingers.</span><span>Best with two hands · Headphones recommended</span></footer>
    </main>
  );
}
