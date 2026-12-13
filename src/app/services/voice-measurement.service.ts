import { Injectable, NgZone, OnDestroy } from '@angular/core';
import { BehaviorSubject, Subject, firstValueFrom } from 'rxjs';
import { VoiceAiService } from './voice-ai.service';
import { ParsedVoiceCommand, parseVoiceAlternatives } from './voice-measurement-parser';

export type VoiceSessionState =
  | 'IDLE'
  | 'SPEAKING_PROMPT'
  | 'LISTENING_VALUE'
  | 'AWAITING_CONFIRM'
  | 'INTERPRETING_AI'
  | 'PAUSED'
  | 'SAVING'
  | 'ERROR';

export interface VoiceStepContext {
  fieldLabel: string;
  currentValue: string;
}

export interface VoiceRateLimit {
  limitRequests: number | null;
  remainingRequests: number | null;
  resetRequests: string | null;
  updatedAt?: string;
}

export type VoiceDebugTag = 'TTS' | 'MIC' | 'STT' | 'LOCAL' | 'AI' | 'CMD' | 'ERR';

export interface VoiceDebugEntry {
  id: number;
  time: string;
  tag: VoiceDebugTag;
  message: string;
  durationMs?: number;
  detail?: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

@Injectable()
export class VoiceMeasurementService implements OnDestroy {
  readonly state$ = new BehaviorSubject<VoiceSessionState>('IDLE');
  readonly lastTranscript$ = new BehaviorSubject<string>('');
  readonly statusMessage$ = new BehaviorSubject<string>('');
  readonly errorMessage$ = new BehaviorSubject<string>('');
  readonly rateLimit$ = new BehaviorSubject<VoiceRateLimit | null>(null);
  readonly sttRateLimit$ = new BehaviorSubject<VoiceRateLimit | null>(null);
  readonly debugLogs$ = new BehaviorSubject<VoiceDebugEntry[]>([]);
  readonly micOpen$ = new BehaviorSubject<boolean>(false);
  readonly micLevel$ = new BehaviorSubject<number>(0);
  readonly sttMode$ = new BehaviorSubject<'whisper' | 'browser'>('browser');
  readonly lastAlternatives$ = new BehaviorSubject<string[]>([]);
  readonly lastAiMs$ = new BehaviorSubject<number | null>(null);
  readonly command$ = new Subject<ParsedVoiceCommand>();

  language: 'en-IN' | 'en-US' = 'en-US';
  aiEnabled = true;
  sttMode: 'whisper' | 'browser' = 'browser';

  private recognition: SpeechRecognitionLike | null = null;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private isListeningActive = false;
  private isSpeaking = false;
  private isProcessingTranscript = false;
  private latestInterimTranscript = '';
  private latestAlternatives: string[] = [];
  private lastLoggedInterim = '';
  private handledFinalInSession = false;
  private speechToken = 0;
  private debugSeq = 0;
  private sttStartRequestedAt = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private speakResumeTimer: ReturnType<typeof setTimeout> | null = null;
  private speakFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private interimStabilityTimer: ReturnType<typeof setTimeout> | null = null;
  private startWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private audioCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private vadSource: MediaStreamAudioSourceNode | null = null;
  private vadProcessor: ScriptProcessorNode | null = null;
  private vadSilentGain: GainNode | null = null;
  private whisperSessionToken = 0;
  private contextProvider: (() => VoiceStepContext) | null = null;

  constructor(private zone: NgZone, private voiceAiService: VoiceAiService) {
    this.sttMode = this.hasBrowserSttSupport ? 'browser' : 'whisper';
    this.sttMode$.next(this.sttMode);
  }

  get hasWhisperSupport(): boolean {
    if (typeof window === 'undefined') return false;
    const win = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    return Boolean(typeof navigator?.mediaDevices?.getUserMedia === 'function' && (win.AudioContext || win.webkitAudioContext));
  }

  get hasBrowserSttSupport(): boolean {
    if (typeof window === 'undefined') return false;
    const win = window as unknown as Record<string, unknown>;
    return Boolean(win['SpeechRecognition'] || win['webkitSpeechRecognition']);
  }

  get isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const hasTts = 'speechSynthesis' in window;
    return hasTts && (this.hasWhisperSupport || this.hasBrowserSttSupport);
  }

  get currentState(): VoiceSessionState {
    return this.state$.value;
  }

  setContextProvider(provider: () => VoiceStepContext): void {
    this.contextProvider = provider;
  }

  addDebugLog(tag: VoiceDebugTag, message: string, durationMs?: number, detail?: string): void {
    const now = new Date();
    const pad = (n: number, len = 2) => String(n).padStart(len, '0');
    const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${pad(now.getMilliseconds(), 3)}`;
    const entry: VoiceDebugEntry = {
      id: ++this.debugSeq,
      time,
      tag,
      message,
      durationMs: durationMs !== undefined ? Math.round(durationMs) : undefined,
      detail
    };
    const updated = [entry, ...this.debugLogs$.value].slice(0, 45);
    this.debugLogs$.next(updated);
  }

  clearDebugLogs(): void {
    this.debugLogs$.next([]);
    this.lastAlternatives$.next([]);
    this.lastAiMs$.next(null);
  }

  setLanguage(lang: 'en-IN' | 'en-US'): void {
    this.language = lang;
    if (this.sttMode === 'browser' && this.isListeningActive && !this.isSpeaking) {
      this.abortRecognition();
      this.scheduleRecognitionRestart(150);
    }
  }

  setSttMode(mode: 'whisper' | 'browser'): void {
    if (mode === 'whisper' && !this.hasWhisperSupport) return;
    if (mode === 'browser' && !this.hasBrowserSttSupport) return;
    if (this.sttMode === mode) return;

    this.sttMode = mode;
    this.sttMode$.next(mode);
    this.addDebugLog('MIC', `Switched STT mode to ${mode === 'whisper' ? 'Whisper AI' : 'Browser Mic'}`);

    if (mode === 'browser') {
      this.teardownWhisperStream();
    } else {
      this.abortRecognition();
    }

    if (this.isListeningActive && !this.isSpeaking && !this.isProcessingTranscript) {
      this.beginListeningForCurrentMode();
    }
  }

  /**
   * Speaks a field prompt or short feedback, muting the microphone during TTS playback
   * to prevent echo self-triggering, then resumes listening automatically.
   */
  speakAndListen(text: string, nextState: 'LISTENING_VALUE' | 'AWAITING_CONFIRM', statusText?: string): void {
    this.clearTimers();
    this.errorMessage$.next('');
    this.isListeningActive = true;
    this.stopCurrentListening(false);

    const targetStatus = statusText || text;
    this.statusMessage$.next(targetStatus);
    this.state$.next('SPEAKING_PROMPT');
    this.speakUtterance(text, () => {
      if (!this.isListeningActive) return;
      this.state$.next(nextState);
      this.beginListeningForCurrentMode();
    });
  }

  /**
   * Immediately opens/keeps the microphone open without a TTS delay,
   * optionally playing a tiny 90ms confirmation chime so the user can say "OK" right away.
   */
  listenImmediately(
    nextState: 'LISTENING_VALUE' | 'AWAITING_CONFIRM',
    statusText?: string,
    playChime = true
  ): void {
    this.clearTimers();
    this.cancelSpeech();
    this.errorMessage$.next('');
    this.isListeningActive = true;
    this.isSpeaking = false;
    this.stopCurrentListening(false);

    if (statusText) {
      this.statusMessage$.next(statusText);
    }
    this.state$.next(nextState);
    if (playChime) {
      this.playConfirmationChime();
    }
    this.beginListeningForCurrentMode();
  }

  /**
   * Speaks a one-off announcement without starting the microphone afterward.
   */
  speakOnce(text: string): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = this.language;
      utterance.rate = 1.02;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Ignore TTS errors on unsupported browsers
    }
  }

  pause(): void {
    this.clearTimers();
    this.isListeningActive = false;
    this.isSpeaking = false;
    this.cancelSpeech();
    this.stopCurrentListening(true);
    this.state$.next('PAUSED');
    this.statusMessage$.next('Voice mode paused');
  }

  stop(): void {
    this.clearTimers();
    this.isListeningActive = false;
    this.isSpeaking = false;
    this.isProcessingTranscript = false;
    this.cancelSpeech();
    this.stopCurrentListening(true);
    this.micOpen$.next(false);
    this.micLevel$.next(0);
    this.lastTranscript$.next('');
    this.statusMessage$.next('');
    this.errorMessage$.next('');
    this.state$.next('IDLE');
    this.addDebugLog('MIC', 'Voice session stopped');
  }

  setSaving(): void {
    this.clearTimers();
    this.isListeningActive = false;
    this.stopCurrentListening(true);
    this.state$.next('SAVING');
    this.statusMessage$.next('Saving measurements...');
  }

  ngOnDestroy(): void {
    this.stop();
  }

  private speakUtterance(text: string, onComplete: () => void): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onComplete();
      return;
    }

    const token = ++this.speechToken;
    const ttsStartAt = performance.now();
    this.isSpeaking = true;
    let completed = false;
    const finish = (reason: 'onend' | 'onerror' | 'fallback-timeout' | 'catch') => {
      if (completed || token !== this.speechToken) return;
      completed = true;
      if (this.speakFallbackTimer) {
        clearTimeout(this.speakFallbackTimer);
        this.speakFallbackTimer = null;
      }
      this.currentUtterance = null;
      this.isSpeaking = false;
      const elapsed = performance.now() - ttsStartAt;
      console.debug('[Voice] TTS end:', text);
      this.addDebugLog('TTS', `Finished "${text}" (${reason})`, elapsed);
      // Small echo buffer after TTS finishes before reopening microphone
      this.speakResumeTimer = setTimeout(() => {
        if (token !== this.speechToken) return;
        this.zone.run(() => onComplete());
      }, 150);
    };

    try {
      window.speechSynthesis.cancel();
      window.speechSynthesis.resume();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = this.language;
      utterance.rate = 1.05;
      utterance.onend = () => finish('onend');
      utterance.onerror = () => finish('onerror');
      // Keep strong reference so Chrome does not GC utterance before onend fires
      this.currentUtterance = utterance;
      console.debug('[Voice] TTS start:', text);
      this.addDebugLog('TTS', `Speaking "${text}"`);
      window.speechSynthesis.speak(utterance);

      // Safety fallback in case browser speechSynthesis stalls without firing onend
      this.speakFallbackTimer = setTimeout(() => finish('fallback-timeout'), Math.max(1800, text.length * 110));
    } catch {
      finish('catch');
    }
  }

  private cancelSpeech(): void {
    this.speechToken++;
    if (this.speakFallbackTimer) {
      clearTimeout(this.speakFallbackTimer);
      this.speakFallbackTimer = null;
    }
    if (this.currentUtterance) {
      this.currentUtterance.onend = null;
      this.currentUtterance.onerror = null;
      this.currentUtterance = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }

  private createRecognition(): SpeechRecognitionLike | null {
    const win = window as unknown as Record<string, unknown>;
    const Ctor = (win['SpeechRecognition'] || win['webkitSpeechRecognition']) as
      | (new () => SpeechRecognitionLike)
      | undefined;
    if (!Ctor) return null;

    this.latestInterimTranscript = '';
    this.latestAlternatives = [];
    this.lastLoggedInterim = '';
    this.handledFinalInSession = false;

    const rec = new Ctor();
    rec.lang = this.language;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 5;

    rec.onstart = () => {
      this.zone.run(() => {
        if (this.startWatchdogTimer) {
          clearTimeout(this.startWatchdogTimer);
          this.startWatchdogTimer = null;
        }
        this.micOpen$.next(true);
        const openMs = this.sttStartRequestedAt ? performance.now() - this.sttStartRequestedAt : undefined;
        console.debug('[Voice] STT active');
        this.addDebugLog('MIC', `Mic OPEN (${this.language})`, openMs);
      });
    };

    rec.onresult = (event: SpeechRecognitionEventLike) => {
      this.zone.run(() => {
        let interim = '';
        let finalText = '';
        const interimAlts: string[] = [];
        const finalAlts: string[] = [];

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const primary = result[0]?.transcript || '';
          if (result.isFinal) {
            finalText += ` ${primary}`;
            for (let j = 0; j < result.length; j++) {
              const alt = result[j]?.transcript?.trim();
              if (alt && !finalAlts.includes(alt)) {
                finalAlts.push(alt);
              }
            }
          } else {
            interim += ` ${primary}`;
            for (let j = 0; j < result.length; j++) {
              const alt = result[j]?.transcript?.trim();
              if (alt && !interimAlts.includes(alt)) {
                interimAlts.push(alt);
              }
            }
          }
        }

        const display = (finalText || interim).trim();
        if (display) {
          this.lastTranscript$.next(display);
        }

        if (finalText.trim()) {
          if (this.interimStabilityTimer) {
            clearTimeout(this.interimStabilityTimer);
            this.interimStabilityTimer = null;
          }
          this.handledFinalInSession = true;
          this.latestInterimTranscript = '';
          this.latestAlternatives = [];
          const alts = finalAlts.length ? finalAlts : [finalText.trim()];
          this.lastAlternatives$.next(alts);
          console.debug('[Voice] STT final alternatives:', alts);
          this.addDebugLog('STT', `Final heard: "${finalText.trim()}"`, undefined, `Alts: [${alts.join(' | ')}]`);
          void this.handleFinalTranscript(finalText.trim(), alts);
          return;
        }

        if (interim.trim()) {
          const cleanInterim = interim.trim();
          const alts = interimAlts.length ? interimAlts : [cleanInterim];
          this.latestInterimTranscript = cleanInterim;
          this.latestAlternatives = alts;
          this.lastAlternatives$.next(alts);
          if (cleanInterim !== this.lastLoggedInterim) {
            this.lastLoggedInterim = cleanInterim;
            this.addDebugLog('STT', `Interim: "${cleanInterim}"`, undefined, `Alts: [${alts.join(' | ')}]`);
          }
          this.scheduleInterimStabilityCheck(cleanInterim, alts);
        }
      });
    };

    rec.onerror = (event: SpeechRecognitionErrorEventLike) => {
      this.zone.run(() => {
        if (this.startWatchdogTimer) {
          clearTimeout(this.startWatchdogTimer);
          this.startWatchdogTimer = null;
        }
        const err = event?.error || 'unknown';
        console.warn('[Voice] SpeechRecognition error:', err, event?.message || '');
        this.addDebugLog('ERR', `Speech error: ${err}`, undefined, event?.message || undefined);
        if (err === 'not-allowed' || err === 'service-not-allowed') {
          this.isListeningActive = false;
          this.micOpen$.next(false);
          this.state$.next('ERROR');
          this.errorMessage$.next('Microphone permission denied. Please allow microphone access in your browser.');
          this.statusMessage$.next('Microphone blocked');
          return;
        }
        if (err === 'audio-capture') {
          this.isListeningActive = false;
          this.micOpen$.next(false);
          this.state$.next('ERROR');
          this.errorMessage$.next('No microphone detected on this device.');
          this.statusMessage$.next('No microphone found');
          return;
        }
        if (err === 'network') {
          this.statusMessage$.next('Speech network hiccup — reconnecting...');
        }
        // 'no-speech' and 'aborted' are normal in voice loops; onend handles restart
      });
    };

    rec.onend = () => {
      this.zone.run(() => {
        if (this.startWatchdogTimer) {
          clearTimeout(this.startWatchdogTimer);
          this.startWatchdogTimer = null;
        }
        if (this.interimStabilityTimer) {
          clearTimeout(this.interimStabilityTimer);
          this.interimStabilityTimer = null;
        }
        this.recognition = null;
        this.micOpen$.next(false);
        this.addDebugLog('MIC', 'Mic CLOSED (onend)');
        if (
          this.isListeningActive &&
          !this.isSpeaking &&
          !this.isProcessingTranscript &&
          (this.currentState === 'LISTENING_VALUE' || this.currentState === 'AWAITING_CONFIRM')
        ) {
          if (!this.handledFinalInSession && this.latestInterimTranscript) {
            const rescued = this.latestInterimTranscript;
            const rescuedAlts = this.latestAlternatives.length ? this.latestAlternatives : [rescued];
            this.latestInterimTranscript = '';
            this.latestAlternatives = [];
            console.debug('[Voice] STT interim rescued on end:', rescuedAlts);
            this.addDebugLog('STT', `Rescued interim on end: "${rescued}"`, undefined, `Alts: [${rescuedAlts.join(' | ')}]`);
            void this.handleFinalTranscript(rescued, rescuedAlts);
            return;
          }
          this.scheduleRecognitionRestart(150);
        }
      });
    };

    return rec;
  }

  private startRecognition(): void {
    if (!this.isListeningActive || this.isSpeaking || this.isProcessingTranscript) return;
    this.abortRecognition();

    const rec = this.createRecognition();
    if (!rec) {
      this.state$.next('ERROR');
      this.errorMessage$.next('Speech recognition is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    this.recognition = rec;
    this.sttStartRequestedAt = performance.now();
    this.startWatchdogTimer = setTimeout(() => {
      this.startWatchdogTimer = null;
      if (this.recognition === rec && this.isListeningActive && !this.isSpeaking && !this.isProcessingTranscript) {
        console.warn('[Voice] STT start watchdog triggered, restarting...');
        this.addDebugLog('ERR', 'Mic start watchdog timeout (1500ms) — restarting');
        this.abortRecognition();
        this.scheduleRecognitionRestart(150);
      }
    }, 1500);

    try {
      console.debug('[Voice] STT start (lang=' + this.language + ')');
      rec.start();
    } catch (err) {
      if (this.startWatchdogTimer) {
        clearTimeout(this.startWatchdogTimer);
        this.startWatchdogTimer = null;
      }
      console.warn('[Voice] STT start exception, retrying:', err);
      this.addDebugLog('ERR', 'STT start exception — retrying');
      this.scheduleRecognitionRestart(250);
    }
  }

  private abortRecognition(): void {
    if (this.startWatchdogTimer) {
      clearTimeout(this.startWatchdogTimer);
      this.startWatchdogTimer = null;
    }
    if (this.interimStabilityTimer) {
      clearTimeout(this.interimStabilityTimer);
      this.interimStabilityTimer = null;
    }
    if (this.recognition) {
      const rec = this.recognition;
      this.recognition = null;
      this.micOpen$.next(false);
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // Ignore
      }
    }
  }

  private scheduleRecognitionRestart(delayMs: number): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
    }
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.isListeningActive && !this.isSpeaking && !this.isProcessingTranscript) {
        this.startRecognition();
      }
    }, delayMs);
  }

  private hasPendingContext(): boolean {
    const ctx: VoiceStepContext = this.contextProvider
      ? this.contextProvider()
      : { fieldLabel: '', currentValue: '' };
    return Boolean(ctx.currentValue && ctx.currentValue.trim() !== '') || this.currentState === 'AWAITING_CONFIRM';
  }

  private scheduleInterimStabilityCheck(text: string, alternatives: string[]): void {
    if (this.interimStabilityTimer) {
      clearTimeout(this.interimStabilityTimer);
      this.interimStabilityTimer = null;
    }

    // Only auto-accept interim results if local parser sees a valid number or command
    const preview = parseVoiceAlternatives(alternatives, this.hasPendingContext());
    if (preview.intent === 'UNKNOWN') return;

    this.interimStabilityTimer = setTimeout(() => {
      this.interimStabilityTimer = null;
      if (
        !this.isListeningActive ||
        this.isSpeaking ||
        this.isProcessingTranscript ||
        this.handledFinalInSession
      ) {
        return;
      }
      this.handledFinalInSession = true;
      this.latestInterimTranscript = '';
      this.latestAlternatives = [];
      console.debug('[Voice] STT interim stabilized (700ms):', alternatives);
      this.addDebugLog('STT', `Interim stabilized (700ms): "${text}"`, 700, `Alts: [${alternatives.join(' | ')}]`);
      void this.handleFinalTranscript(text, alternatives);
    }, 700);
  }

  private async handleFinalTranscript(transcript: string, alternatives: string[] = [transcript]): Promise<void> {
    if (!this.isListeningActive || this.isProcessingTranscript) return;
    this.isProcessingTranscript = true;
    this.abortRecognition();

    const ctx: VoiceStepContext = this.contextProvider
      ? this.contextProvider()
      : { fieldLabel: '', currentValue: '' };
    const hasPendingValue = Boolean(ctx.currentValue && ctx.currentValue.trim() !== '') || this.currentState === 'AWAITING_CONFIRM';
    const stateBeforeAi: VoiceSessionState = hasPendingValue ? 'AWAITING_CONFIRM' : 'LISTENING_VALUE';

    // 1. Run local deterministic parser across all recognition alternatives first (instant, zero cost)
    const candidateList = alternatives.length ? alternatives : [transcript];
    const localStart = performance.now();
    let parsed = parseVoiceAlternatives(candidateList, hasPendingValue);
    const localMs = performance.now() - localStart;
    console.debug('[Voice] Local parse:', candidateList, '->', parsed);
    this.addDebugLog(
      'LOCAL',
      `${parsed.intent}${parsed.value ? '=' + parsed.value : ''}`,
      localMs,
      `Input: [${candidateList.join(' | ')}]`
    );

    // 2. If no alternative matched locally, try backend AI fallback (Groq via model-agnostic adapter)
    if (parsed.intent === 'UNKNOWN' && this.aiEnabled) {
      this.state$.next('INTERPRETING_AI');
      this.statusMessage$.next('Understanding with AI...');
      parsed = await this.tryAiFallback(transcript, ctx, stateBeforeAi);
      console.debug('[Voice] AI fallback result:', parsed);
    }

    this.isProcessingTranscript = false;

    if (!this.isListeningActive) return;

    if (parsed.intent === 'UNKNOWN') {
      this.state$.next(stateBeforeAi);
      this.statusMessage$.next(`Didn't catch "${transcript}". Please say a number${hasPendingValue ? ' or OK' : ''}.`);
      this.beginListeningForCurrentMode();
      return;
    }

    this.command$.next(parsed);
  }

  // --- Whisper AI Mic (PCM Pre-Roll Ring Buffer + Web Audio VAD -> 16kHz WAV) ---

  private beginListeningForCurrentMode(): void {
    if (!this.isListeningActive || this.isSpeaking || this.isProcessingTranscript) return;
    if (this.sttMode === 'whisper' && this.hasWhisperSupport) {
      void this.startWhisperListening();
    } else {
      this.startRecognition();
    }
  }

  private stopCurrentListening(releaseStream: boolean): void {
    this.abortRecognition();
    this.stopWhisperLoop();
    if (releaseStream) {
      this.teardownWhisperStream();
    }
  }

  private async ensureWhisperStream(): Promise<boolean> {
    if (this.mediaStream && this.vadProcessor && this.audioCtx) {
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }
      return true;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });

      const win = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
      const Ctx = win.AudioContext || win.webkitAudioContext;
      if (!Ctx) {
        stream.getTracks().forEach(t => t.stop());
        return false;
      }

      if (!this.audioCtx) {
        this.audioCtx = new Ctx();
      }
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }

      const source = this.audioCtx.createMediaStreamSource(stream);
      const processor = this.audioCtx.createScriptProcessor(2048, 1, 1);
      const silentGain = this.audioCtx.createGain();
      silentGain.gain.value = 0;

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(this.audioCtx.destination);

      this.mediaStream = stream;
      this.vadSource = source;
      this.vadProcessor = processor;
      this.vadSilentGain = silentGain;
      return true;
    } catch (err) {
      const name = (err as { name?: string })?.name || '';
      const msg = (err as { message?: string })?.message || String(err);
      this.zone.run(() => {
        this.isListeningActive = false;
        this.micOpen$.next(false);
        this.state$.next('ERROR');
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          this.errorMessage$.next('Microphone permission denied. Please allow microphone access in your browser.');
          this.statusMessage$.next('Microphone blocked');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          this.errorMessage$.next('No microphone detected on this device.');
          this.statusMessage$.next('No microphone found');
        } else {
          this.errorMessage$.next(`Could not start microphone: ${msg}`);
          this.statusMessage$.next('Microphone error');
        }
        this.addDebugLog('ERR', `Whisper mic error: ${name || msg}`);
      });
      return false;
    }
  }

  private async startWhisperListening(): Promise<void> {
    if (!this.isListeningActive || this.isSpeaking || this.isProcessingTranscript) return;

    this.stopWhisperLoop();
    const token = ++this.whisperSessionToken;
    const ready = await this.ensureWhisperStream();
    if (!ready || token !== this.whisperSessionToken || !this.isListeningActive || this.isSpeaking || this.isProcessingTranscript) {
      return;
    }

    const processor = this.vadProcessor;
    const audioCtx = this.audioCtx;
    if (!processor || !audioCtx) return;

    const sampleRate = audioCtx.sampleRate || 48000;
    const preRollMaxFrames = Math.max(4, Math.ceil((0.35 * sampleRate) / 2048));
    const calibrationEndAt = performance.now() + 220;
    const SILENCE_HOLD_MS = 500;
    const MIN_SPEECH_MS = 160;
    const MAX_CLIP_MS = 3500;

    let noiseSum = 0;
    let noiseCount = 0;
    let threshold = 0.025;
    let recording = false;
    let speechStartedAt = 0;
    let lastSpeechAt = 0;
    let lastMeterEmitAt = 0;
    const preRollFrames: Float32Array[] = [];
    const speechFrames: Float32Array[] = [];

    this.zone.run(() => {
      this.micOpen$.next(true);
      this.addDebugLog('MIC', `Whisper PCM listening (${sampleRate}Hz, 350ms pre-roll)`);
    });

    processor.onaudioprocess = (ev: AudioProcessingEvent) => {
      if (token !== this.whisperSessionToken || !this.isListeningActive || this.isSpeaking || this.isProcessingTranscript) {
        processor.onaudioprocess = null;
        return;
      }

      const input = ev.inputBuffer.getChannelData(0);
      let sumSq = 0;
      for (let i = 0; i < input.length; i++) {
        sumSq += input[i] * input[i];
      }
      const rms = Math.sqrt(sumSq / input.length);
      const now = performance.now();

      if (now - lastMeterEmitAt >= 80) {
        lastMeterEmitAt = now;
        const level = Math.min(100, Math.round(rms * 550));
        this.zone.run(() => this.micLevel$.next(level));
      }

      const frameCopy = new Float32Array(input);

      if (!recording) {
        preRollFrames.push(frameCopy);
        if (preRollFrames.length > preRollMaxFrames) {
          preRollFrames.shift();
        }

        if (now < calibrationEndAt) {
          noiseSum += rms;
          noiseCount++;
          return;
        }

        if (noiseCount > 0) {
          const noiseFloor = noiseSum / noiseCount;
          threshold = Math.max(0.025, Math.min(0.12, noiseFloor * 2.8));
          noiseCount = 0;
        }

        if (rms >= threshold) {
          recording = true;
          speechStartedAt = now;
          lastSpeechAt = now;
          speechFrames.push(...preRollFrames);
          preRollFrames.length = 0;
          this.zone.run(() => this.addDebugLog('MIC', `Speech detected (rms=${rms.toFixed(3)} >= ${threshold.toFixed(3)})`));
        }
        return;
      }

      speechFrames.push(frameCopy);
      if (rms >= threshold) {
        lastSpeechAt = now;
      }

      const elapsed = now - speechStartedAt;
      const silenceFor = now - lastSpeechAt;
      if ((elapsed >= MIN_SPEECH_MS && silenceFor >= SILENCE_HOLD_MS) || elapsed >= MAX_CLIP_MS) {
        processor.onaudioprocess = null;
        const wavBlob = this.encodeWav16k(speechFrames, sampleRate);
        this.zone.run(() => {
          this.micOpen$.next(false);
          this.micLevel$.next(0);
          void this.transcribeWhisperClip(wavBlob, token);
        });
      }
    };
  }

  private encodeWav16k(chunks: Float32Array[], sourceSampleRate: number): Blob {
    let totalLen = 0;
    for (const c of chunks) {
      totalLen += c.length;
    }
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    const targetRate = 16000;
    let resampled: Float32Array;
    if (sourceSampleRate === targetRate) {
      resampled = merged;
    } else {
      const ratio = sourceSampleRate / targetRate;
      const newLen = Math.max(1, Math.floor(merged.length / ratio));
      resampled = new Float32Array(newLen);
      for (let i = 0; i < newLen; i++) {
        const srcIdx = i * ratio;
        const idx0 = Math.floor(srcIdx);
        const idx1 = Math.min(merged.length - 1, idx0 + 1);
        const frac = srcIdx - idx0;
        resampled[i] = merged[idx0] * (1 - frac) + merged[idx1] * frac;
      }
    }

    const dataSize = resampled.length * 2;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeStr = (pos: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(pos + i, str.charCodeAt(i));
      }
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    let bytePos = 44;
    for (let i = 0; i < resampled.length; i++) {
      const clamped = Math.max(-1, Math.min(1, resampled[i]));
      view.setInt16(bytePos, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      bytePos += 2;
    }

    return new Blob([buffer], { type: 'audio/wav' });
  }

  private async transcribeWhisperClip(blob: Blob, token: number): Promise<void> {
    if (token !== this.whisperSessionToken || !this.isListeningActive || this.isProcessingTranscript) return;

    this.isProcessingTranscript = true;
    const prevState: 'LISTENING_VALUE' | 'AWAITING_CONFIRM' =
      this.currentState === 'AWAITING_CONFIRM' ? 'AWAITING_CONFIRM' : 'LISTENING_VALUE';
    const ctx: VoiceStepContext = this.contextProvider
      ? this.contextProvider()
      : { fieldLabel: '', currentValue: '' };

    this.statusMessage$.next('Listening with Whisper AI...');
    const startedAt = performance.now();

    try {
      const response = await firstValueFrom(this.voiceAiService.transcribe(blob, ctx.fieldLabel));
      const elapsed = performance.now() - startedAt;

      if (token !== this.whisperSessionToken || !this.isListeningActive) {
        this.isProcessingTranscript = false;
        return;
      }

      const data = response?.responseObject;
      if (data?.sttRateLimit) {
        this.sttRateLimit$.next(data.sttRateLimit);
      }

      const text = typeof data?.text === 'string' ? data.text.trim() : '';
      const nsp = typeof data?.noSpeechProb === 'number' ? `, nsp=${data.noSpeechProb.toFixed(2)}` : '';
      this.addDebugLog(
        'STT',
        text ? `Whisper heard: "${text}"` : 'Whisper heard: (silence)',
        elapsed,
        `${(blob.size / 1024).toFixed(1)}KB${nsp}`
      );

      if (!text) {
        this.isProcessingTranscript = false;
        this.state$.next(prevState);
        this.statusMessage$.next(
          prevState === 'AWAITING_CONFIRM'
            ? `Recorded ${ctx.currentValue} in — say "OK" to move next, or say another number to replace.`
            : `Listening for ${ctx.fieldLabel}...`
        );
        void this.startWhisperListening();
        return;
      }

      this.lastTranscript$.next(text);
      this.lastAlternatives$.next([text]);
      this.isProcessingTranscript = false;
      this.state$.next(prevState);
      await this.handleFinalTranscript(text, [text]);
    } catch (err) {
      const elapsed = performance.now() - startedAt;
      this.isProcessingTranscript = false;
      this.addDebugLog('ERR', 'Whisper request failed', elapsed, String((err as { message?: string })?.message || err));
      if (token === this.whisperSessionToken && this.isListeningActive) {
        this.state$.next(prevState);
        this.statusMessage$.next('Whisper error — retrying mic...');
        void this.startWhisperListening();
      }
    }
  }

  private stopWhisperLoop(): void {
    this.whisperSessionToken++;
    if (this.vadProcessor) {
      this.vadProcessor.onaudioprocess = null;
    }
    this.micOpen$.next(false);
    this.micLevel$.next(0);
  }

  private teardownWhisperStream(): void {
    this.stopWhisperLoop();
    if (this.vadProcessor) {
      try {
        this.vadProcessor.disconnect();
      } catch {
        // Ignore
      }
      this.vadProcessor = null;
    }
    if (this.vadSilentGain) {
      try {
        this.vadSilentGain.disconnect();
      } catch {
        // Ignore
      }
      this.vadSilentGain = null;
    }
    if (this.vadSource) {
      try {
        this.vadSource.disconnect();
      } catch {
        // Ignore
      }
      this.vadSource = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(t => t.stop());
      this.mediaStream = null;
    }
  }

  private async tryAiFallback(
    transcript: string,
    ctx: VoiceStepContext,
    stateBeforeAi: VoiceSessionState
  ): Promise<ParsedVoiceCommand> {
    const aiStart = performance.now();
    this.addDebugLog('AI', `Calling POST /voice/interpret ("${transcript}")`, undefined, `State: ${stateBeforeAi}, Field: ${ctx.fieldLabel}`);
    try {
      const response = await firstValueFrom(
        this.voiceAiService.interpret({
          transcript,
          fieldLabel: ctx.fieldLabel,
          currentValue: ctx.currentValue,
          state: stateBeforeAi,
          language: this.language
        })
      );

      const aiMs = performance.now() - aiStart;
      this.lastAiMs$.next(Math.round(aiMs));

      const data = response?.responseObject;
      if (data?.rateLimit) {
        this.rateLimit$.next(data.rateLimit);
      }
      if (response?.isSuccess && data && data.intent && data.intent !== 'UNKNOWN') {
        this.addDebugLog('AI', `Response: ${data.intent}${data.value ? '=' + data.value : ''}`, aiMs, `Source: ${data.source || 'ai'}`);
        return {
          intent: data.intent,
          value: data.value ?? null,
          confidence: typeof data.confidence === 'number' ? data.confidence : 0.85,
          source: 'ai'
        };
      }
      this.addDebugLog('AI', `Response: UNKNOWN`, aiMs, `Source: ${data?.source || 'ai'}`);
    } catch (err) {
      const aiMs = performance.now() - aiStart;
      this.lastAiMs$.next(Math.round(aiMs));
      console.warn('[Voice] AI fallback request failed:', err);
      this.addDebugLog('ERR', `AI request failed`, aiMs, String((err as { message?: string })?.message || err));
    }

    return {
      intent: 'UNKNOWN',
      value: null,
      confidence: 0,
      source: 'local'
    };
  }

  private playConfirmationChime(): void {
    if (typeof window === 'undefined') return;
    try {
      const win = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
      const Ctx = win.AudioContext || win.webkitAudioContext;
      if (!Ctx) return;

      if (!this.audioCtx) {
        this.audioCtx = new Ctx();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }

      const now = this.audioCtx.currentTime;
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.095);
    } catch {
      // Ignore Web Audio restrictions
    }
  }

  private clearTimers(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.speakResumeTimer) {
      clearTimeout(this.speakResumeTimer);
      this.speakResumeTimer = null;
    }
    if (this.speakFallbackTimer) {
      clearTimeout(this.speakFallbackTimer);
      this.speakFallbackTimer = null;
    }
    if (this.interimStabilityTimer) {
      clearTimeout(this.interimStabilityTimer);
      this.interimStabilityTimer = null;
    }
    if (this.startWatchdogTimer) {
      clearTimeout(this.startWatchdogTimer);
      this.startWatchdogTimer = null;
    }
  }
}
