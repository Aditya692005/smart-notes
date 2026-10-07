import { useEffect, useRef, useState } from "react";
import { socket } from "../api/socket.js";
import { formatTime } from "../utils/formatTime.js";

const LANGUAGES = [
  { id: "en", label: "English" },
  { id: "multi", label: "Multilingual (e.g. Hindi + English)" },
];
// Formats Deepgram accepts directly; Chrome/Edge record webm, Firefox can do both
const MIME_TYPES = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus"];

// Stop recording and turn the microphone off
function releaseMic(recorderRef, streamRef) {
  if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  streamRef.current?.getTracks().forEach((track) => track.stop());
  recorderRef.current = null;
  streamRef.current = null;
}

function LiveRecorder({ onFinished, onActiveChange }) {
  const [title, setTitle] = useState("");
  const [language, setLanguage] = useState("en");
  const [phase, setPhase] = useState("idle"); // idle | starting | recording | stopping
  const [lines, setLines] = useState([]); // settled sentences
  const [interim, setInterim] = useState(""); // words still being recognised
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const [savedNoteId, setSavedNoteId] = useState(null); // shown after an error

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const noteIdRef = useRef(null);
  const sendQueueRef = useRef(Promise.resolve()); // keeps audio chunks in order
  const transcriptRef = useRef(null);

  // Lets the parent lock the other tabs while recording
  useEffect(() => {
    onActiveChange?.(phase !== "idle");
  }, [phase, onActiveChange]);

  // Recording timer
  useEffect(() => {
    if (phase !== "recording") return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  // Keep the newest words in view
  useEffect(() => {
    transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight });
  }, [lines, interim]);

  // Messages from the server during a recording
  useEffect(() => {
    function handleTranscript(result) {
      if (result.isFinal) {
        setLines((prev) => [...prev, result.text]);
        setInterim("");
      } else {
        setInterim(result.text);
      }
    }
    // The server already saved what was said; show the error and a link to the note
    function stopWithError(message) {
      if (!recorderRef.current) return;
      releaseMic(recorderRef, streamRef);
      setError(message);
      setSavedNoteId(noteIdRef.current);
      setPhase("idle");
    }
    function handleLiveError({ message }) {
      stopWithError(message);
    }
    function handleDisconnect() {
      stopWithError("Connection to the server was lost. What was recorded so far has been saved.");
    }

    socket.on("live:transcript", handleTranscript);
    socket.on("live:error", handleLiveError);
    socket.on("disconnect", handleDisconnect);
    return () => {
      socket.off("live:transcript", handleTranscript);
      socket.off("live:error", handleLiveError);
      socket.off("disconnect", handleDisconnect);
      // Leaving the page mid-recording: stop, and keep what was said
      if (recorderRef.current) {
        releaseMic(recorderRef, streamRef);
        socket.emit("live:stop");
      }
    };
  }, []);

  async function start() {
    setError("");
    setSavedNoteId(null);
    setLines([]);
    setInterim("");
    setSeconds(0);

    const mimeType = MIME_TYPES.find((type) => window.MediaRecorder?.isTypeSupported(type));
    if (!navigator.mediaDevices?.getUserMedia || !mimeType) {
      setError("Live recording isn't supported in this browser. Please use Chrome, Edge or Firefox.");
      return;
    }

    setPhase("starting");
    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      setError(
        err.name === "NotAllowedError"
          ? "Microphone access was blocked. Allow it from the icon in the address bar and try again."
          : `Could not use the microphone: ${err.message}`,
      );
      setPhase("idle");
      return;
    }

    let response;
    try {
      response = await socket.timeout(10000).emitWithAck("live:start", { title: title.trim(), language });
    } catch {
      response = { error: "The server didn't respond. Is the backend running?" };
    }
    if (response.error) {
      releaseMic(recorderRef, streamRef);
      setError(response.error);
      setPhase("idle");
      return;
    }
    noteIdRef.current = response.noteId;

    const recorder = new MediaRecorder(streamRef.current, { mimeType });
    recorder.ondataavailable = (e) => {
      if (!e.data.size) return;
      sendQueueRef.current = sendQueueRef.current.then(async () =>
        socket.emit("live:audio", await e.data.arrayBuffer()),
      );
    };
    recorder.start(250); // a chunk every 250 ms
    recorderRef.current = recorder;
    setPhase("recording");
  }

  async function stop() {
    const recorder = recorderRef.current;
    if (!recorder) return;
    setPhase("stopping");

    // Wait for the last audio chunk, and for it to be sent, before telling the server
    await new Promise((resolve) => {
      recorder.addEventListener("stop", resolve, { once: true });
      recorder.stop();
    });
    await sendQueueRef.current;
    releaseMic(recorderRef, streamRef);

    let response;
    try {
      response = await socket.timeout(20000).emitWithAck("live:stop");
    } catch {
      response = { noteId: noteIdRef.current }; // the server finishes it anyway
    }
    setPhase("idle");
    if (response.noteId) onFinished({ _id: response.noteId });
    else setError(response.error || "Could not finish the recording");
  }

  const active = phase !== "idle";

  return (
    <div>
      {!active && (
        <div className="row g-2">
          <div className="col-md-5">
            <input
              className="form-control"
              placeholder="Title (optional, defaults to date and time)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="col-md-4">
            <select
              className="form-select"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              aria-label="Spoken language"
            >
              {LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-3 d-grid">
            <button className="btn btn-danger" onClick={start}>
              Start recording
            </button>
          </div>
        </div>
      )}

      {active && (
        <div className="d-flex align-items-center gap-3">
          <span className="fw-semibold">
            {phase === "recording" && <span className="text-danger me-1">&#9679;</span>}
            {phase === "starting" && "Starting microphone..."}
            {phase === "recording" && `Recording ${formatTime(seconds)}`}
            {phase === "stopping" && "Saving..."}
          </span>
          <button className="btn btn-outline-danger btn-sm" onClick={stop} disabled={phase !== "recording"}>
            Stop
          </button>
        </div>
      )}

      {(active || lines.length > 0) && (
        <div
          ref={transcriptRef}
          className="border rounded p-3 mt-3 bg-light"
          style={{ maxHeight: "250px", overflowY: "auto" }}
          aria-live="polite"
        >
          {lines.length === 0 && !interim && (
            <span className="text-muted">Start speaking; your words will appear here...</span>
          )}
          {lines.map((line, i) => (
            <span key={i}>{line} </span>
          ))}
          {interim && <span className="text-muted">{interim}</span>}
        </div>
      )}

      {error && (
        <div className="alert alert-danger mt-3 mb-0">
          {error}
          {savedNoteId && (
            <button className="btn btn-link btn-sm p-0 ms-2 align-baseline" onClick={() => onFinished({ _id: savedNoteId })}>
              Open the saved note
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default LiveRecorder;
