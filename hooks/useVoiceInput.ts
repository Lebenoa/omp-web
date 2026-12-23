"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Dictation into the composer through the Web Speech API. Chrome-only by
 * design (the speech engine ships with the browser; nothing is sent to an
 * omp-web server) and honest about its limits: availability is probed at
 * mount, mic permission failures surface as a state, and interim transcript
 * streams into the input until the user stops or the engine settles.
 */

export type VoiceState = "unsupported" | "idle" | "listening" | "error";

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function useVoiceInput(
  language: string,
  onTranscript: (text: string, done: boolean) => void,
) {
  const [state, setState] = useState<VoiceState>("unsupported");
  const [interim, setInterim] = useState("");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  const languageRef = useRef(language);
  const finalRef = useRef<string>("");

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
    languageRef.current = language;
  }, [onTranscript, language]);

  useEffect(() => {
    if (!getRecognitionCtor()) return; // stays "unsupported"
    setState("idle");
    return () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
    };
  }, []);

  const stop = useCallback(() => {
    recognitionRef.current?.stop();
  }, []);

  const start = useCallback(() => {
    const ctor = getRecognitionCtor();
    if (!ctor) {
      setState("unsupported");
      return;
    }
    if (recognitionRef.current) {
      recognitionRef.current.abort();
      recognitionRef.current = null;
    }
    const recognition = new ctor();
    recognition.lang = languageRef.current;
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.maxAlternatives = 1;
    finalRef.current = "";

    recognition.onresult = (event) => {
      let interimText = "";
      let finalText = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result[0]?.transcript ?? "";
        if (result.length > 0 && typeof result === "object" && "isFinal" in result) {
          // results are SpeechRecognitionResult-like; isFinal is an own property
          if ((result as unknown as { isFinal?: boolean }).isFinal) finalText += transcript;
          else interimText += transcript;
        } else {
          interimText += transcript;
        }
      }
      if (finalText) finalRef.current += finalText;
      const combined = (finalRef.current + interimText).trim();
      setInterim(interimText.trim());
      onTranscriptRef.current(combined, false);
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setState("error");
        recognitionRef.current = null;
      }
      // transient errors (no-speech, network) end via onend; stay in listening
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      if (finalRef.current) {
        onTranscriptRef.current(finalRef.current.trim(), true);
      }
      setInterim("");
      setState("idle");
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setState("listening");
    } catch {
      setState("error");
      recognitionRef.current = null;
    }
  }, []);

  const toggle = useCallback(() => {
    if (state === "listening") stop();
    else start();
  }, [state, start, stop]);

  return { state, interim, start, stop, toggle };
}