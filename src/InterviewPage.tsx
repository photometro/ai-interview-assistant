import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, AudioLines, CheckCircle2, ChevronDown, ClipboardList, ExternalLink, FileText, FileUp, LoaderCircle,
  MessageCircle, Mic, MicOff, PhoneOff, Send, Settings2, Sparkles, UserRound,
  Volume2, X,
} from 'lucide-react';
import { api, type Book, type InterviewReport, type InterviewSession } from './lib/api';

const LEGACY_ACTIVE_SESSION_KEY = 'interview-practice.active-session';

function wavFromChunks(chunks: Float32Array[], sampleRate: number) {
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const input = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    input.set(chunk, offset);
    offset += chunk.length;
  }
  const ratio = sampleRate / 16000;
  const outLength = Math.floor(input.length / ratio);
  const pcm = new ArrayBuffer(44 + outLength * 2);
  const view = new DataView(pcm);
  const write = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  };
  write(0, 'RIFF');
  view.setUint32(4, 36 + outLength * 2, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, outLength * 2, true);
  for (let i = 0; i < outLength; i++) {
    const position = i * ratio;
    const left = Math.floor(position);
    const fraction = position - left;
    const sample = input[left] * (1 - fraction) + (input[Math.min(left + 1, input.length - 1)] ?? 0) * fraction;
    const clipped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, clipped < 0 ? Math.round(clipped * 32768) : Math.round(clipped * 32767), true);
  }
  return new Blob([pcm], { type: 'audio/wav' });
}

function CitationLinks({ citations }: { citations: Array<{ url: string; title: string }> }) { if (!citations.length) return null; return <div className="citation-list"><span className="citation-label">联网来源</span>{citations.map((citation, index) => <a key={citation.url + index} href={citation.url} target="_blank" rel="noopener noreferrer" className="citation-link"><span>{citation.title}</span><ExternalLink size={12}/></a>)}</div>; }
type Props = {
  books: Book[];
  defaultBookId?: string;
  configured: boolean;
  onBack: () => void;
  onToast: (message: string) => void;
};

type PendingTurn = { sessionId: string; answer: string; clientTurnId: string };
type Capture = {
  context: AudioContext;
  stream: MediaStream;
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  samples: Float32Array<ArrayBuffer>;
  rafId: number;
};

type VoiceState = 'idle' | 'ready' | 'listening' | 'hearing' | 'transcribing' | 'thinking' | 'paused';

export function InterviewPage({ books, defaultBookId, configured, onBack, onToast }: Props) {
  const [bookId, setBookId] = useState(defaultBookId || books[0]?.id || '');
  const [categories, setCategories] = useState<Array<{ id: string; title: string }>>([]);
  const [categoryId, setCategoryId] = useState('');
  const [role, setRole] = useState('桌面运维实习生');
  const [count, setCount] = useState(5);
  const [followups, setFollowups] = useState(1);
  const [session, setSession] = useState<InterviewSession | null>(null); const [resumeSession, setResumeSession] = useState<InterviewSession | null>(null); const [restoringSession,setRestoringSession]=useState(true);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [streaming, setStreaming] = useState(''); const [streamingCitations,setStreamingCitations]=useState<Array<{url:string;title:string;startIndex:number;endIndex:number}>>([]);
  const [report, setReport] = useState<InterviewReport | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [candidateFile, setCandidateFile] = useState<File | null>(null);
  const [richLayout, setRichLayout] = useState(false);
  const [textMode, setTextMode] = useState(false);
  const [transcriptExpanded, setTranscriptExpanded] = useState(false);
  const [autoVoice, setAutoVoice] = useState(false);
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [recognizedText, setRecognizedText] = useState('');
  const [voiceRetryText, setVoiceRetryText] = useState('');
  const [recording, setRecording] = useState(false);
  const [asrBusy, setAsrBusy] = useState(false);
  const [speakingId, setSpeakingId] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const nativeSpeechRef = useRef<SpeechSynthesisUtterance | null>(null);
  const playbackTokenRef = useRef(0);
  const chunksRef = useRef<Float32Array[]>([]);
  const preRollRef = useRef<Float32Array[]>([]);
  const speechActiveRef = useRef(false);
  const speechStartedAtRef = useRef(0);
  const silenceMsRef = useRef(0);
  const listeningRef = useRef(false);
  const autoVoiceRef = useRef(false);
  const busyRef = useRef(false);
  const asrBusyRef = useRef(false);
  const speakingRef = useRef(false);
  const processingTurnRef = useRef(false);
  const captureRef = useRef<Capture | null>(null);
  const visualizerRef = useRef<HTMLDivElement>(null);
  const noiseFloorRef = useRef(0.0025);
  const sessionRef = useRef<InterviewSession | null>(null);
  const sendRef = useRef<(spokenAnswer?: string) => Promise<void>>(async () => {});
  const submitVoiceTurnRef = useRef<() => void>(() => {});
  const bottomRef = useRef<HTMLDivElement>(null);
  const pendingTurnRef = useRef<PendingTurn | null>(null);
  const lastSpokenMessageRef = useRef('');

  const keepSession = (next: InterviewSession) => {
    sessionRef.current = next;
    setSession(next);
    setReport(next.report ?? null);
  };

  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      let legacyId: string | null = null;
      let canClearLegacy = false;
      try { legacyId = window.localStorage.getItem(LEGACY_ACTIVE_SESSION_KEY); } catch {}
      try {
        const saved = await api.getActiveInterview();
        let restored = saved.session;
        if (restored) canClearLegacy = true;
        if (!restored && legacyId) {
          try {
            restored = await api.getInterview(legacyId);
            await api.setActiveInterview(restored.id);
            canClearLegacy = true;
          } catch (error) {
            if (!restored) {
              if (error instanceof Error && error.message === '找不到这场面试。') {
                canClearLegacy = true;
                onToast('上次模拟面试已无法恢复，请重新开始。');
              } else {
                onToast('上次面试暂时无法迁入数据库，下次打开时会重试。');
              }
            } else {
              onToast('上次面试已读取，但恢复指针暂时无法迁入数据库。');
            }
          }
        }
        if (cancelled) return;
        if (restored) {
          const latest = [...restored.messages].reverse().find((message) => message.role === 'assistant');
          lastSpokenMessageRef.current = latest?.id ?? '';
          setResumeSession(restored);
          setRole(restored.role);
          setBookId(restored.bookId);
          setCount(restored.questionCount);
          setFollowups(restored.maxFollowups);
        }
        if (legacyId && canClearLegacy) {
          try { window.localStorage.removeItem(LEGACY_ACTIVE_SESSION_KEY); } catch {}
        }
      } catch (error) {
        if (!cancelled) onToast(error instanceof Error ? `上次面试暂时无法读取：${error.message}` : '上次面试暂时无法读取。');
      } finally {
        if (!cancelled) setRestoringSession(false);
      }
    };
    void restore();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (bookId) api.getBook(bookId)
      .then((book) => setCategories(book.categories.map((category) => ({ id: category.id, title: category.title }))))
      .catch(() => {});
  }, [bookId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [session?.messages.length, streaming, streamingCitations, status, recognizedText]);

  useEffect(() => () => {
    const capture = captureRef.current;
    captureRef.current = null;
    if (capture) {
      cancelAnimationFrame(capture.rafId);
      capture.source.disconnect();
      capture.analyser.disconnect();
      capture.stream.getTracks().forEach((track) => track.stop());
      void capture.context.close().catch(() => {});
    }
    audioRef.current?.pause();
    audioRef.current = null;
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = null;
  }, []);

  const start = async () => {
    if (!bookId) {
      onToast('请先导入一个题库。');
      return;
    }
    setBusy(true);
    try {
      const fileInfo = candidateFile
        ? await api.uploadInterviewFile(candidateFile, richLayout ? 'rich_layout_recognition' : 'text_recognition')
        : null;
      const next = await api.startInterview({
        bookId,
        role,
        questionCount: count,
        maxFollowups: followups,
        ...(categoryId ? { categoryId } : {}),
        ...(fileInfo ? { fileId: fileInfo.fileId, fileName: fileInfo.fileName } : {}),
      });
      pendingTurnRef.current = null;
      setAnswer('');
      setRecognizedText('');
      setVoiceRetryText('');
      setTranscriptExpanded(false);
      setAutoVoice(false);
      autoVoiceRef.current = false;
      setResumeSession(null);
      keepSession(next);
    } catch (error) {
      onToast(error instanceof Error ? error.message : '无法开始面试');
    } finally {
      setBusy(false);
    }
  };

  const startNewInterview = async () => {
    try { await api.setActiveInterview(null); }
    catch (error) { onToast(error instanceof Error ? error.message : '无法清除上次面试指针。'); }
    closeCapture();
    stopPlayback();
    pendingTurnRef.current = null;
    sessionRef.current = null;
    lastSpokenMessageRef.current = '';
    setSession(null);
    setResumeSession(null);
    setReport(null);
    setAnswer('');
    setRecognizedText('');
    setVoiceRetryText('');
    setTranscriptExpanded(false);
    setAutoVoice(false);
    autoVoiceRef.current = false;
    setVoiceState('idle');
    setTextMode(false);
    setStatus('');
    setStreaming(''); setStreamingCitations([]);
  };

  const send = async (spokenAnswer = answer) => {
    const activeSession = sessionRef.current;
    if (!activeSession || activeSession.status !== 'active' || !spokenAnswer.trim() || busyRef.current) return;
    const value = spokenAnswer.trim();
    const existing = pendingTurnRef.current;
    const pending = existing?.sessionId === activeSession.id && existing.answer === value
      ? existing
      : { sessionId: activeSession.id, answer: value, clientTurnId: crypto.randomUUID() };
    pendingTurnRef.current = pending;
    setAnswer('');
    setVoiceRetryText('');
    busyRef.current = true;
    setBusy(true);
    setVoiceState('thinking');
    setStatus('面试官正在回应你的回答…');
    setStreaming(''); setStreamingCitations([]);
    try {
      await api.streamAnswer(activeSession.id, {
        answer: value,
        clientTurnId: pending.clientTurnId,
      }, {
        status: (text) => setStatus(text),
        delta: (text) => {
          setStatus('');
          setStreaming((current) => current + text);
        },
        citations: (citations) => setStreamingCitations(citations),
        done: (updated) => {
          pendingTurnRef.current = null;
          keepSession(updated);
          setRecognizedText('');
          setVoiceRetryText('');
          setStreaming(''); setStreamingCitations([]);
          setStatus('');
        },
        error: (text) => {
          setAnswer(value);
          setVoiceRetryText(value);
          if (autoVoiceRef.current) {
            autoVoiceRef.current = false;
            setAutoVoice(false);
            closeCapture();
            setVoiceState('paused');
          }
          setStreaming(''); setStreamingCitations([]);
          setStatus('');
          onToast(text);
        },
      });
    } catch (error) {
      setAnswer(value);
      setVoiceRetryText(value);
      if (autoVoiceRef.current) {
        autoVoiceRef.current = false;
        setAutoVoice(false);
        closeCapture();
        setVoiceState('paused');
      }
      setStreaming(''); setStreamingCitations([]);
      setStatus('');
      onToast(error instanceof Error ? error.message : '发送失败，回答已保留，可重试。');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  sendRef.current = send;

  const makeReport = async () => {
    if (!session) return;
    setReportBusy(true);
    try {
      const nextReport = await api.getReport(session.id);
      setReport(nextReport);
      setSession((current) => current ? { ...current, report: nextReport } : current);
    } catch (error) {
      onToast(error instanceof Error ? error.message : '复盘生成失败');
    } finally {
      setReportBusy(false);
    }
  };

  const clearVoiceSegment = () => {
    chunksRef.current = [];
    preRollRef.current = [];
    speechActiveRef.current = false;
    speechStartedAtRef.current = 0;
    silenceMsRef.current = 0;
    setRecording(false);
  };

  function closeCapture() {
    listeningRef.current = false;
    clearVoiceSegment();
    const capture = captureRef.current;
    captureRef.current = null;
    if (!capture) return;
    cancelAnimationFrame(capture.rafId);
    capture.source.disconnect();
    capture.analyser.disconnect();
    capture.stream.getTracks().forEach((track) => track.stop());
    void capture.context.close().catch(() => {});
    visualizerRef.current?.style.setProperty('--voice-scale', '1');
    visualizerRef.current?.style.setProperty('--voice-level', '0');
    visualizerRef.current?.querySelectorAll<HTMLElement>('.voice-wave-line i').forEach((bar) => bar.style.setProperty('--bar-scale', '.22'));
  }

  const pauseListening = () => {
    listeningRef.current = false;
    clearVoiceSegment();
    visualizerRef.current?.style.setProperty('--voice-scale', '1');
    visualizerRef.current?.style.setProperty('--voice-level', '0');
    visualizerRef.current?.querySelectorAll<HTMLElement>('.voice-wave-line i').forEach((bar) => bar.style.setProperty('--bar-scale', '.22'));
  };

  const beginListening = () => {
    if (!captureRef.current || !autoVoiceRef.current || sessionRef.current?.status !== 'active'
      || busyRef.current || asrBusyRef.current || speakingRef.current) return;
    clearVoiceSegment();
    listeningRef.current = true;
    setVoiceState('listening');
  };

  const startRecording = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('当前浏览器不支持麦克风录音。');
      if (!captureRef.current) {
        let stream: MediaStream | null = null;
        let context: AudioContext | null = null;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
          context = new AudioContext();
          await context.resume();
          const source = context.createMediaStreamSource(stream);
          const analyser = context.createAnalyser();
          analyser.fftSize = 1024;
          analyser.smoothingTimeConstant = 0.24;
          source.connect(analyser);
          const capture: Capture = {
            context,
            stream,
            source,
            analyser,
            samples: new Float32Array(analyser.fftSize),
            rafId: 0,
          };
          captureRef.current = capture;
          const waveformBars = Array.from(visualizerRef.current?.querySelectorAll<HTMLElement>('.voice-wave-line i') ?? []);

          const measureAudio = () => {
            if (captureRef.current !== capture) return;
            analyser.getFloatTimeDomainData(capture.samples);
            let power = 0;
            for (let index = 0; index < capture.samples.length; index++) {
              const sample = capture.samples[index];
              power += sample * sample;
            }
            const rms = Math.sqrt(power / capture.samples.length);
            const level = Math.min(1, rms / 0.075);
            visualizerRef.current?.style.setProperty('--voice-level', level.toFixed(3));
            visualizerRef.current?.style.setProperty('--voice-scale', (1 + level * 0.22).toFixed(3));
            if (waveformBars.length) {
              const segmentSize = Math.floor(capture.samples.length / waveformBars.length);
              waveformBars.forEach((bar, barIndex) => {
                const start = barIndex * segmentSize;
                const end = barIndex === waveformBars.length - 1 ? capture.samples.length : start + segmentSize;
                let segmentPower = 0;
                for (let index = start; index < end; index++) segmentPower += capture.samples[index] * capture.samples[index];
                const segmentRms = Math.sqrt(segmentPower / Math.max(1, end - start));
                bar.style.setProperty('--bar-scale', (0.22 + Math.min(1, segmentRms / 0.045) * 1.38).toFixed(3));
              });
            }

            if (!listeningRef.current || busyRef.current || asrBusyRef.current || speakingRef.current) {
              capture.rafId = requestAnimationFrame(measureAudio);
              return;
            }

            const noiseFloor = noiseFloorRef.current;
            const threshold = speechActiveRef.current
              ? Math.max(0.007, Math.min(0.014, noiseFloor * 1.8))
              : Math.max(0.009, Math.min(0.019, noiseFloor * 2.6));
            const hasVoice = rms >= threshold;
            if (!speechActiveRef.current && !hasVoice) {
              noiseFloorRef.current = noiseFloor * 0.94 + rms * 0.06;
              preRollRef.current.push(capture.samples.slice());
              if (preRollRef.current.length > 12) preRollRef.current.shift();
              capture.rafId = requestAnimationFrame(measureAudio);
              return;
            }

            const durationMs = capture.samples.length / capture.context.sampleRate * 1000;
            const now = performance.now();
            if (!speechActiveRef.current) {
              speechActiveRef.current = true;
              speechStartedAtRef.current = now;
              silenceMsRef.current = 0;
              chunksRef.current = [...preRollRef.current, capture.samples.slice()];
              preRollRef.current = [];
              setRecording(true);
              setVoiceState('hearing');
              capture.rafId = requestAnimationFrame(measureAudio);
              return;
            }

            chunksRef.current.push(capture.samples.slice());
            silenceMsRef.current = hasVoice ? 0 : silenceMsRef.current + durationMs;
            const speechDuration = now - speechStartedAtRef.current;
            if ((silenceMsRef.current >= 2500 && speechDuration >= 550) || speechDuration >= 120000) {
              submitVoiceTurnRef.current();
            }
            capture.rafId = requestAnimationFrame(measureAudio);
          };
          capture.rafId = requestAnimationFrame(measureAudio);
        } catch (error) {
          captureRef.current = null;
          stream?.getTracks().forEach((track) => track.stop());
          if (context) void context.close().catch(() => {});
          throw error;
        }
      }
      autoVoiceRef.current = true;
      setAutoVoice(true);
      setVoiceState('ready');
    } catch (error) {
      onToast(error instanceof Error ? error.message : '无法开启麦克风，请检查浏览器权限。');
    }
  };

  const pauseVoiceConversation = () => {
    autoVoiceRef.current = false;
    setAutoVoice(false);
    closeCapture();
    setVoiceState('paused');
  };

  const submitVoiceTurn = async () => {
    if (processingTurnRef.current || !captureRef.current || !speechActiveRef.current) return;
    processingTurnRef.current = true;
    listeningRef.current = false;
    const capture = captureRef.current;
    const chunks = chunksRef.current;
    chunksRef.current = [];
    preRollRef.current = [];
    speechActiveRef.current = false;
    silenceMsRef.current = 0;
    setRecording(false);
    setVoiceState('transcribing');
    asrBusyRef.current = true;
    setAsrBusy(true);
    const blob = wavFromChunks(chunks, capture.context.sampleRate);
    if (blob.size <= 44) {
      asrBusyRef.current = false;
      processingTurnRef.current = false;
      setAsrBusy(false);
      onToast('没有录到清晰回答，请再说一次。');
      return;
    }
    try {
      const result = await api.transcribeAudio(blob);
      const transcript = result.text.trim();
      if (!transcript) {
        onToast('没有识别到清晰内容，请再说一次。');
        setVoiceState('listening');
        return;
      }
      setRecognizedText(transcript);
      setVoiceState('thinking');
      await sendRef.current(transcript);
    } catch (error) {
      onToast(error instanceof Error ? error.message : '语音识别失败');
    } finally {
      asrBusyRef.current = false;
      processingTurnRef.current = false;
      setAsrBusy(false);
    }
  };

  submitVoiceTurnRef.current = () => { void submitVoiceTurn(); };

  const stopPlayback = () => {
    playbackTokenRef.current += 1;
    speakingRef.current = false;
    window.speechSynthesis?.cancel();
    nativeSpeechRef.current = null;
    audioRef.current?.pause();
    audioRef.current = null;
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = null;
    setSpeakingId('');
  };

  const speak = async (messageId: string, text: string) => {
    if (speakingId === messageId) {
      stopPlayback();
      return;
    }
    stopPlayback();
    pauseListening();
    const token = playbackTokenRef.current;
    speakingRef.current = true;
    setSpeakingId(messageId);
    setVoiceState('thinking');
    try {
      const blob = await api.synthesize(text);
      if (token !== playbackTokenRef.current) return;
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      audioUrlRef.current = url;
      const release = () => {
        if (audioUrlRef.current === url) {
          URL.revokeObjectURL(url);
          audioUrlRef.current = null;
          audioRef.current = null;
          speakingRef.current = false;
          setSpeakingId('');
        }
      };
      audio.onended = release;
      audio.onerror = release;
      try {
        await audio.play();
      } catch (playError) {
        if (token !== playbackTokenRef.current || !('speechSynthesis' in window)) throw playError;
        URL.revokeObjectURL(url);
        audioRef.current = null;
        audioUrlRef.current = null;
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'zh-CN';
        utterance.rate = 0.96;
        utterance.onend = () => {
          if (token === playbackTokenRef.current) {
            nativeSpeechRef.current = null;
            speakingRef.current = false;
            setSpeakingId('');
          }
        };
        utterance.onerror = () => {
          if (token === playbackTokenRef.current) {
            nativeSpeechRef.current = null;
            speakingRef.current = false;
            setSpeakingId('');
          }
        };
        nativeSpeechRef.current = utterance;
        window.speechSynthesis.speak(utterance);
      }
    } catch (error) {
      if (token === playbackTokenRef.current) {
        stopPlayback();
        onToast(error instanceof Error ? error.message : '语音合成失败');
      }
    }
  };

  useEffect(() => {
    if (!session) return;
    const latestAssistantMessage = [...session.messages].reverse().find((message) => message.role === 'assistant');
    if (!latestAssistantMessage || lastSpokenMessageRef.current === latestAssistantMessage.id) return;
    const isNewClosingMessage = session.status === 'completed' && Boolean(lastSpokenMessageRef.current);
    if (session.status !== 'active' && !isNewClosingMessage) {
      lastSpokenMessageRef.current = latestAssistantMessage.id;
      return;
    }
    lastSpokenMessageRef.current = latestAssistantMessage.id;
    void speak(latestAssistantMessage.id, latestAssistantMessage.content);
  }, [session?.id, session?.messages.length]);

  useEffect(() => {
    if (session?.status !== 'active') {
      pauseListening();
      if (session?.status === 'completed') {
        autoVoiceRef.current = false;
        setAutoVoice(false);
        closeCapture();
        setVoiceState('paused');
      }
      return;
    }
    if (!autoVoice || !captureRef.current) {
      pauseListening();
      setVoiceState(autoVoice ? 'ready' : 'paused');
      return;
    }
    if (busy || asrBusy || speakingId) {
      pauseListening();
      return;
    }
    beginListening();
  }, [session?.id, session?.status, autoVoice, busy, asrBusy, speakingId]);

  const returnToPreparation = () => {
    const current = sessionRef.current;
    if (!current || busyRef.current || asrBusyRef.current) return;
    pauseVoiceConversation();
    stopPlayback();
    sessionRef.current = null;
    setSession(null);
    setResumeSession(current);
    setReport(null);
    setAnswer('');
    setRecognizedText('');
    setVoiceRetryText('');
    setTranscriptExpanded(false);
    setTextMode(false);
    setStatus('');
    setStreaming('');
    setStreamingCitations([]);
    setVoiceState('idle');
  };

  const continuePreviousInterview = () => {
    if (!resumeSession) return;
    const lastMessage = resumeSession.messages.at(-1);
    keepSession(resumeSession);
    setResumeSession(null);
    if (resumeSession.status === 'active' && lastMessage?.role === 'user') {
      pendingTurnRef.current = {
        sessionId: resumeSession.id,
        answer: lastMessage.content,
        clientTurnId: lastMessage.clientTurnId || crypto.randomUUID(),
      };
      void send(lastMessage.content);
    }
  };

  const useTextReply = () => {
    pauseVoiceConversation();
    setTextMode(true);
  };

  const useVoiceReply = () => {
    setTextMode(false);
    void startRecording();
  };

  if (!session) return (
    <div className="page-stack interview-setup">
      <button className="back-link" onClick={onBack}><ArrowLeft size={16}/> 返回</button>
      <div className="interview-setup-heading">
        <div>
          <div className="eyebrow">语音练习 · 面试场景</div>
          <h1>练习一场真正的对话</h1>
          <p>面试官会自然提问并根据回答追问。你说完停顿后，系统自动识别并接着聊；面试结束后用文字复盘。</p>
        </div>
        <div className="interview-setup-duration"><b>{count}</b><span>个考察方向</span><small>预计 {Math.max(8, count * 3)}–{Math.max(14, count * 4)} 分钟</small></div>
      </div>

      {resumeSession && (
        <section className="resume-interview-card" aria-label="上次的模拟面试">
          <div className="resume-interview-copy">
            <span className="eyebrow">{resumeSession.status === 'active' ? '未完成的面试' : '上次面试'}</span>
            <b>{resumeSession.role}</b>
            <small>{resumeSession.status === 'active'
              ? resumeSession.messages.at(-1)?.role === 'user'
                ? '上次回答尚未收到面试官回复；继续时会自动重试这一条。'
                : `已交流 ${Math.min(resumeSession.currentIndex, resumeSession.questionCount)} / ${resumeSession.questionCount} 个考察方向，可从当前进度继续。`
              : '面试已结束，可查看对话记录和文字复盘。'}</small>
          </div>
          <button className="button button-secondary" onClick={continuePreviousInterview}>
            {resumeSession.status === 'active'
              ? resumeSession.messages.at(-1)?.role === 'user' ? '恢复面试并重试回答' : '继续上次面试'
              : '查看上次面试'} <ArrowRight size={15}/>
          </button>
        </section>
      )}

      {!configured && (
        <div className="warning-banner key-warning">
          <Sparkles size={18}/>
          <div>
            <b>先配置 DeepSeek API Key</b>
            <p>模拟面试需要连接 DeepSeek。Key 只保存在本机项目的忽略文件中，请返回首页进入设置完成配置。</p>
          </div>
        </div>
      )}

      <div className="setup-layout">
        <div className="surface-card setup-form">
          <div className="setup-card-head">
            <span className="setup-icon"><Settings2 size={18}/></span>
            <div><b>面试设置</b><small>按你的目标安排一场练习</small></div>
          </div>
          <label>
            应聘岗位
            <input value={role} onChange={(event) => setRole(event.target.value)} maxLength={120} placeholder="例如：桌面运维实习生"/>
          </label>
          <label>
            练习题库
            <select value={bookId} onChange={(event) => { setBookId(event.target.value); setCategoryId(''); }}>
              {books.map((book) => <option key={book.id} value={book.id}>{book.title}</option>)}
            </select>
          </label>
          <label>
            面试范围
            <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
              <option value="">全部分类</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.title}</option>)}
            </select>
          </label>
          <div className="candidate-file-box">
            <div className="candidate-file-head candidate-file-upload-row">
              <span className="candidate-file-upload-icon"><FileUp size={19}/></span>
              <span className="candidate-file-upload-copy"><b>{candidateFile ? '本次面试资料' : '添加简历或岗位资料'}</b><small>AI 会结合你的经历和岗位要求动态追问</small></span>
              <button
                type="button"
                className="candidate-upload-action"
                onClick={() => fileInputRef.current?.click()}
                disabled={!configured || busy}
              >
                <FileUp size={16}/>{candidateFile ? '更换资料' : '上传资料'}
              </button>
              <input
                ref={fileInputRef}
                hidden
                type="file"
                accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.md,.png,.jpg,.jpeg,.webp"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file && file.size > 10 * 1024 * 1024) {
                    onToast('资料文件不能超过 10 MB。');
                    event.target.value = '';
                    return;
                  }
                  setCandidateFile(file ?? null);
                }}
              />
            </div>
            {candidateFile ? (
              <div className="selected-file">
                <FileText className="selected-file-icon" size={16} aria-hidden="true"/>
                <span className="selected-file-name">{candidateFile.name}</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="移除资料"
                  onClick={() => { setCandidateFile(null); if (fileInputRef.current) fileInputRef.current.value = ''; }}
                ><X size={15} aria-hidden="true"/></button>
              </div>
            ) : <p>PDF、Word、PPT、文本或图片，最多 10 MB。</p>}
            <label className="file-layout-toggle">
              <input type="checkbox" checked={richLayout} onChange={(event) => setRichLayout(event.target.checked)}/>
              <span className="file-layout-copy">
                <b>文件有图表或截图，需要一并读取</b>
                <small>仅在资料包含图表或截图时开启，会增加模型费用</small>
              </span>
            </label>
            <small className="file-disclosure">文件会发送给 DeepSeek 解析，七天后过期。上传与读取可能产生费用。</small>
          </div>
          <div className="range-setting">
            <div><span>考察方向数</span><b>{count} 个</b></div>
            <input type="range" min="3" max="10" value={count} onChange={(event) => setCount(Number(event.target.value))}/>
            <small>约 10–20 分钟</small>
          </div>
          <div className="range-setting">
            <div><span>每题追问</span><b>{followups === 0 ? '不追问' : '最多 ' + followups + ' 次'}</b></div>
            <div className="choice-pills">
              {[0, 1, 2].map((value) => (
                <button key={value} className={followups === value ? 'selected' : ''} onClick={() => setFollowups(value)}>
                  {value === 0 ? '无' : value + ' 次'}
                </button>
              ))}
            </div>
          </div>
          <button className="button button-primary start-interview" onClick={() => void start()} disabled={busy || restoringSession || !configured || !bookId || !role.trim()}>
            {busy || restoringSession ? <LoaderCircle size={17} className="spin"/> : <MessageCircle size={17}/>}
            {restoringSession ? '恢复上次面试…' : busy ? '正在准备…' : '开始模拟面试'} <ArrowRight size={16}/>
          </button>
          <p className="privacy-note">对话记录保存在本机，可随时查看和删除。</p>
        </div>
        <aside className="interview-aside voice-setup-note">
          <div className="eyebrow">AI 面试官 · 资深招聘面试官</div>
          <h2>像一场真实的面试</h2>
          <p className="voice-setup-intro">题库提供考察范围，AI 会结合你的自我介绍、资料和回答动态选题、调整顺序并追问，不会逐题照读。</p>
          <div className="voice-flow-list">
            <div><span>01</span><p><b>从自我介绍开始</b><small>面试官先了解你的经历，再决定从哪个方向切入。</small></p></div>
            <div><span>02</span><p><b>围绕岗位自然交流</b><small>结合简历和回答追问细节，也会调整考察顺序。</small></p></div>
            <div><span>03</span><p><b>留出你的提问时间</b><small>交流结束后礼貌收尾，并生成文字复盘。</small></p></div>
          </div>
          <p className="voice-privacy-note">面试官会认真倾听、针对性追问；不确定的信息会先向你确认，不会把参考答案当作固定台词。</p>
        </aside>
      </div>
    </div>
  );

  const latestAssistantMessage = [...session.messages].reverse().find((message) => message.role === 'assistant');
  const voiceStatus = session.status === 'completed'
    ? '面试已结束'
    : recording
      ? '正在听你说'
      : asrBusy
        ? '正在识别回答…'
        : busy
          ? '面试官正在回应…'
          : speakingId
            ? '面试官正在说'
            : autoVoice
              ? '正在聆听，轮到你了'
              : '语音尚未开启';
  const voiceHint = recording
    ? '说完后停顿约 2.5 秒，系统会自动识别并提交。'
    : asrBusy
      ? '正在把你的回答转成文字…'
      : busy
        ? '回答已送出，面试官正在接话。'
        : speakingId
          ? '你可以先听完，也可以点击“打断并回答”。'
          : autoVoice
            ? '麦克风已开启。直接回答即可，不必手动停止。'
            : '开启麦克风后进入连续对话；暂停或结束面试时会关闭。';

  const phaseLabel = session.status === 'completed' || session.phase === 'completed'
    ? '已完成'
    : session.phase === 'introduction'
      ? '自我介绍'
      : session.phase === 'candidate_questions'
        ? '候选人提问'
        : `考察 ${Math.min(Math.max(session.currentIndex, 1), session.questionCount)} / ${session.questionCount}`;
  const progress = session.phase === 'introduction'
    ? 4
    : session.phase === 'candidate_questions' || session.status === 'completed'
      ? 100
      : Math.max(4, Math.min(96, session.currentIndex / Math.max(1, session.questionCount) * 100));

  return (
    <div className="interview-live">
      <header className="interview-live-head">
        <button className="back-link" onClick={returnToPreparation} disabled={busy || asrBusy}><ArrowLeft size={16}/> 返回准备</button>
        <div className="live-title"><span className="live-dot"/><span>AI 模拟面试</span><small>{session.role}</small></div>
        <div className="live-counter">{phaseLabel}</div>
      </header>
      <div className="live-progress"><i style={{ width: progress + '%' }}/></div>
      <section className={'voice-interviewer-stage voice-state-' + voiceState + ' ' + (recording ? 'is-recording' : speakingId ? 'is-speaking' : '')} aria-live="polite">
        <div ref={visualizerRef} className="voice-visualizer" aria-hidden="true">
          <span className="voice-orbit voice-orbit-a"/>
          <span className="voice-orbit voice-orbit-b"/>
          <span className="voice-orbit voice-orbit-c"/>
          <span className="voice-orb"><AudioLines size={30}/></span>
          <span className="voice-wave-line">{Array.from({ length: 25 }, (_, index) => <i key={index}/>)}</span>
        </div>
        <div className="voice-stage-copy">
          <div className="voice-stage-label"><span className="live-dot"/>{voiceStatus}</div>
          <h1>{session.status === 'completed' ? '这场面试结束了' : recording ? '我在听你说' : speakingId ? '面试官正在说' : busy ? '面试官正在思考' : session.phase === 'introduction' ? '先认识一下你' : session.phase === 'candidate_questions' ? '轮到你提问' : '岗位交流'}</h1>
          <p className="voice-stage-prompt">{session.status === 'completed' ? '生成文字复盘，回顾回答表现与下一步练习重点。' : voiceHint}</p>
          {session.status === 'active' && latestAssistantMessage && (
            <button className="voice-replay" onClick={() => void speak(latestAssistantMessage.id, latestAssistantMessage.content)}>
              <Volume2 size={15}/>{speakingId === latestAssistantMessage.id ? '停止播放' : '重听面试官'}
            </button>
          )}
        </div>
        {session.status === 'active' && (
          <div className="voice-current-line" aria-live="polite">
            <span>{streaming ? '面试官' : recognizedText ? '你刚才说' : '当前对话'}</span>
            <p>{streaming || recognizedText || latestAssistantMessage?.content || '面试官会在这里开启对话。'}</p>
          </div>
        )}
      </section>

      <section className={'voice-transcript conversation-thread ' + (transcriptExpanded ? 'is-expanded' : '')} aria-label="面试对话记录">
        <button className="conversation-thread-head" onClick={() => setTranscriptExpanded((expanded) => !expanded)} aria-expanded={transcriptExpanded}>
          <b>对话记录</b>
          <small>{session.messages.length + (recognizedText && !session.messages.some((message) => message.role === 'user' && message.content === recognizedText) ? 1 : 0)} 条</small>
          <ChevronDown size={16} aria-hidden="true"/>
        </button>
        {transcriptExpanded && <div className="chat-transcript">
        {session.messages.map((message) => (
          <div className={'chat-line ' + (message.role === 'user' ? 'candidate-line' : '')} key={message.id}>
            <span className={'chat-avatar ' + (message.role === 'user' ? 'candidate-avatar' : '')}>
              {message.role === 'user' ? <UserRound size={17}/> : '面'}
            </span>
            <div className="chat-content">
              <span>{message.role === 'user' ? '你' : 'AI 面试官'}</span>
              <p>{message.content}</p>
              {message.role === 'assistant' && <CitationLinks citations={message.citations ?? []}/>}
              {message.role === 'assistant' && (
                <button className="message-audio" onClick={() => void speak(message.id, message.content)}>
                  <Volume2 size={13} aria-hidden="true"/>{speakingId === message.id ? '停止朗读' : '朗读'}
                </button>
              )}
            </div>
          </div>
        ))}
        {recognizedText && !session.messages.some((message) => message.role === 'user' && message.content === recognizedText) && (
          <div className="chat-line candidate-line" aria-live="polite">
            <span className="chat-avatar candidate-avatar"><UserRound size={17}/></span>
            <div className="chat-content"><span>你 · 刚刚</span><p>{recognizedText}</p></div>
          </div>
        )}
        {(status || streaming) && (
          <div className="chat-line">
            <span className="chat-avatar">面</span>
            <div className="chat-content">
              <span>AI 面试官</span>
              <p>{streaming || <em className="thinking"><i/> <i/> <i/> {status}</em>}</p>
              <CitationLinks citations={streamingCitations}/>
            </div>
          </div>
        )}
        <div ref={bottomRef}/>
        </div>}
      </section>

      {session.status === 'completed' && (
        <div className="report-cta">
          <div><b>本场面试结束</b><span>回顾表现，看看下一次可以进步的方向。</span></div>
          <div className="report-actions">
            <button className="button button-secondary" onClick={startNewInterview}>开始新面试</button>
            <button className="button button-primary" onClick={() => void makeReport()} disabled={reportBusy}>
              {reportBusy ? <LoaderCircle size={16} className="spin"/> : <ClipboardList size={16}/>}
              {report ? '重新生成复盘' : '生成面试复盘'}
            </button>
          </div>
        </div>
      )}

      {report && (
        <section className="report-card">
          <div className="report-title">
            <span className="title-icon pink-icon"><Sparkles size={18}/></span>
            <div><div className="eyebrow">本场练习回顾</div><h2>这场面试的复盘</h2></div>
          </div>
          <p className="report-summary">{report.summary}</p>
          <div className="report-columns">
            <div><h3>做得不错</h3>{report.strengths.map((item, index) => <p key={index}>· {item}</p>)}</div>
            <div><h3>下一步可以练</h3>{report.nextFocus.map((item, index) => <p key={index}>＋ {item}</p>)}</div>
          </div>
          {report.questions.map((question, index) => (
            <details className="report-question" key={index}>
              <summary>第 {index + 1} 题的回答建议</summary>
              <p>{question.structure}</p>
              {question.covered?.map((item, i) => <small key={'covered-' + i}><CheckCircle2 size={14} aria-hidden="true"/> {item}</small>)}
              {question.additions?.map((item, i) => <small key={'addition-' + i}>＋ {item}</small>)}
              {question.caution?.map((item, i) => <small key={'caution-' + i}>! {item}</small>)}
            </details>
          ))}
        </section>
      )}

      {session.status === 'active' && (
        <>
          {!textMode ? (
            <section className="voice-reply-panel">
              <button
                className={'voice-record-control ' + (autoVoice ? 'recording' : '')}
                onClick={() => autoVoice ? pauseVoiceConversation() : void startRecording()}
                disabled={asrBusy}
                aria-label={autoVoice ? '暂停语音对话' : '开启语音对话'}
              >
                {asrBusy ? <LoaderCircle size={23} className="spin"/> : autoVoice ? <MicOff size={23}/> : <Mic size={23}/>}
              </button>
              <div className="voice-reply-copy">
                <b>{recording ? '正在听你说' : speakingId ? '面试官正在说' : busy ? '面试官正在回应' : autoVoice ? '通话已连接，直接回答' : '接通语音面试'}</b>
                <span>{autoVoice ? voiceHint : '开启后持续聆听；每轮回答会自动识别、回应并继续对话。'}</span>
              </div>
              <div className="voice-reply-actions">
                {speakingId && <button className="button button-secondary button-small" onClick={stopPlayback}>打断并回答</button>}
                {voiceRetryText && <button className="button button-secondary button-small" onClick={() => void send(voiceRetryText)} disabled={busy || asrBusy}>重试刚才的回答</button>}
                <button className="button button-secondary button-small" onClick={useTextReply} disabled={busy || asrBusy}>文字回答</button>
                {autoVoice && <button className="button button-secondary button-small" onClick={pauseVoiceConversation} disabled={busy || asrBusy}>暂停语音</button>}
              </div>
            </section>
          ) : (
            <section className="voice-reply-panel text-reply-panel">
              <textarea
                rows={3}
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void send();
                  }
                }}
                placeholder="输入你的回答…"
                disabled={busy || asrBusy}
              />
              <div className="text-reply-actions">
                <button className="text-button" onClick={useVoiceReply}>返回语音对话</button>
                <button className="button button-primary" onClick={() => void send()} disabled={!answer.trim() || busy || asrBusy}>
                  {busy ? <LoaderCircle size={17} className="spin"/> : <Send size={16}/>}发送回答
                </button>
              </div>
            </section>
          )}
        </>
      )}

      {session.status === 'active' && <footer className="chat-footer">
        面试过程以语音交流为主；结束通话后可查看文字复盘。
        <button onClick={() => {
          if (window.confirm('结束并保存这场面试？')) {
            pauseVoiceConversation();
            stopPlayback();
            void api.finishInterview(session.id).then(keepSession).catch((error) => onToast(error.message));
          }
        }}><PhoneOff size={14}/> 结束通话</button>
      </footer>}
    </div>
  );
}
