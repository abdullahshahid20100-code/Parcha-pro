import { useCallback, useEffect, useRef, useState } from 'react';

export type SpeechLangCode = 'ur-PK' | 'en-US';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  readonly length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
  readonly message?: string;
}

interface SpeechRecognitionInstanceLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: ((ev: Event) => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: ((ev: Event) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function mapSpeechError(code: string, lang: SpeechLangCode): string {
  const isUrdu = lang === 'ur-PK';
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return isUrdu
        ? 'مائیکروفون کی اجازت نہیں ملی۔ براہ کرم براؤزر میں Mic permission آن کریں۔'
        : 'Microphone permission was denied. Please allow microphone access in your browser.';
    case 'audio-capture':
      return isUrdu
        ? 'اس ڈیوائس پر کوئی مائیکروفون نہیں ملا۔'
        : 'No microphone was found on this device.';
    case 'no-speech':
      return isUrdu
        ? 'کوئی آواز سنائی نہیں دی۔ دوبارہ مائیک دبا کر بولیں۔'
        : 'No speech was detected. Please tap the mic and try speaking again.';
    case 'network':
      return isUrdu
        ? 'آواز شناخت کرنے میں نیٹ ورک کا مسئلہ آ گیا۔ انٹرنیٹ چیک کریں۔'
        : 'Network error during voice recognition. Please check your internet connection.';
    case 'language-not-supported':
      return isUrdu
        ? 'آپ کا براؤزر اردو وائس ٹائپنگ سپورٹ نہیں کرتا۔ Google Chrome استعمال کریں۔'
        : 'Selected voice language is not supported in this browser. Try Google Chrome.';
    default:
      return isUrdu
        ? 'وائس ٹائپنگ شروع نہیں ہو سکی۔ دوبارہ کوشش کریں۔'
        : 'Could not capture voice right now. Please try again.';
  }
}

export interface UseSpeechToTextOptions {
  lang: SpeechLangCode;
  /** Called with the full live text (base text before recording + finalized + interim speech). */
  onTranscriptChange: (nextText: string) => void;
  onError: (message: string) => void;
}

export function useSpeechToText({ lang, onTranscriptChange, onError }: UseSpeechToTextOptions) {
  const [isSupported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()));
  const [listening, setListening] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const baseTextRef = useRef('');
  const finalSegmentsRef = useRef('');
  const langRef = useRef<SpeechLangCode>(lang);
  const onTranscriptRef = useRef(onTranscriptChange);
  const onErrorRef = useRef(onError);
  const manualStopRef = useRef(false);

  langRef.current = lang;
  onTranscriptRef.current = onTranscriptChange;
  onErrorRef.current = onError;

  const stop = useCallback(() => {
    manualStopRef.current = true;
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // ignore if already stopped
      }
    }
    setListening(false);
  }, []);

  const start = useCallback((existingText: string) => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      const msg =
        langRef.current === 'ur-PK'
          ? 'اس براؤزر میں وائس ٹائپنگ دستیاب نہیں ہے۔ براہ کرم Google Chrome یا Edge استعمال کریں۔'
          : 'Voice typing is not supported in this browser. Please use Google Chrome or Edge.';
      onErrorRef.current(msg);
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore cleanup errors
      }
      recognitionRef.current = null;
    }

    const trimmedBase = existingText.trimEnd();
    baseTextRef.current = trimmedBase ? `${trimmedBase} ` : '';
    finalSegmentsRef.current = '';
    manualStopRef.current = false;

    const recognition = new Ctor();
    recognition.lang = langRef.current;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setListening(true);
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const piece = res?.[0]?.transcript || '';
        if (!piece) continue;
        if (res.isFinal) {
          finalSegmentsRef.current += `${piece.trim()} `;
        } else {
          interim += piece;
        }
      }
      const combined = `${baseTextRef.current}${finalSegmentsRef.current}${interim}`.replace(/\s{2,}/g, ' ');
      onTranscriptRef.current(combined.trimStart());
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      if (event.error === 'aborted' && manualStopRef.current) {
        return;
      }
      if (event.error === 'no-speech' && manualStopRef.current) {
        return;
      }
      onErrorRef.current(mapSpeechError(event.error, langRef.current));
      setListening(false);
    };

    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      onErrorRef.current(
        langRef.current === 'ur-PK'
          ? 'مائیکروفون شروع نہیں ہو سکا۔ براہ کرم دوبارہ کوشش کریں۔'
          : 'Could not start the microphone. Please try again.'
      );
    }
  }, []);

  const toggle = useCallback(
    (existingText: string) => {
      if (listening) {
        stop();
      } else {
        start(existingText);
      }
    },
    [listening, start, stop]
  );

  useEffect(() => {
    return () => {
      manualStopRef.current = true;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  return {
    isSupported,
    listening,
    start,
    stop,
    toggle,
  };
}
