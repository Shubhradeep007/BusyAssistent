const els = {
  statusPill: document.getElementById("statusPill"),
  statusText: document.getElementById("statusText"),
  ownerTitle: document.getElementById("ownerTitle"),
  greetingText: document.getElementById("greetingText"),
  orb: document.getElementById("orb"),
  phaseLabel: document.getElementById("phaseLabel"),
  intakeView: document.getElementById("intakeView"),
  successView: document.getElementById("successView"),
  tabVoice: document.getElementById("tabVoice"),
  tabText: document.getElementById("tabText"),
  voicePane: document.getElementById("voicePane"),
  voiceIdleActions: document.getElementById("voiceIdleActions"),
  voiceSpeakingActions: document.getElementById("voiceSpeakingActions"),
  voiceRecordingActions: document.getElementById("voiceRecordingActions"),
  startAssistantBtn: document.getElementById("startAssistantBtn"),
  directRecordBtn: document.getElementById("directRecordBtn"),
  skipGreetingBtn: document.getElementById("skipGreetingBtn"),
  stopRecordBtn: document.getElementById("stopRecordBtn"),
  reRecordBtn: document.getElementById("reRecordBtn"),
  recTimer: document.getElementById("recTimer"),
  audioPreviewWrap: document.getElementById("audioPreviewWrap"),
  audioPreview: document.getElementById("audioPreview"),
  voiceHint: document.getElementById("voiceHint"),
  transcriptLabel: document.getElementById("transcriptLabel"),
  transcriptInput: document.getElementById("transcriptInput"),
  callerName: document.getElementById("callerName"),
  callerPhone: document.getElementById("callerPhone"),
  urgencyButtons: Array.from(document.querySelectorAll(".urgency-btn")),
  errorBanner: document.getElementById("errorBanner"),
  messageForm: document.getElementById("messageForm"),
  submitBtn: document.getElementById("submitBtn"),
  resultUrgency: document.getElementById("resultUrgency"),
  resultReasonRow: document.getElementById("resultReasonRow"),
  resultReason: document.getElementById("resultReason"),
  resultSummaryRow: document.getElementById("resultSummaryRow"),
  resultSummary: document.getElementById("resultSummary"),
  resultTranscript: document.getElementById("resultTranscript"),
  resultNote: document.getElementById("resultNote"),
  sendAnotherBtn: document.getElementById("sendAnotherBtn"),
};

const state = {
  ownerName: "User",
  greeting:
    "Hi! I'm currently busy and can't take your call. Please tell me what the issue is and I'll forward it right away.",
  busy: true,
  urgency: "NORMAL",
  audioBlob: null,
  audioUrl: null,
  mediaStream: null,
  mediaRecorder: null,
  chunks: [],
  recognition: null,
  isRecording: false,
  timerId: null,
  startedAt: 0,
  baseTranscript: "",
};

function showError(msg) {
  if (!msg) {
    els.errorBanner.classList.add("hidden");
    els.errorBanner.textContent = "";
    return;
  }
  els.errorBanner.textContent = msg;
  els.errorBanner.classList.remove("hidden");
}

function setVoiceStage(stage) {
  els.orb.classList.remove("speaking", "listening");
  els.voiceIdleActions.classList.add("hidden");
  els.voiceSpeakingActions.classList.add("hidden");
  els.voiceRecordingActions.classList.add("hidden");

  if (stage === "speaking") {
    els.orb.classList.add("speaking");
    els.phaseLabel.textContent = "Speaking greeting...";
    els.voiceSpeakingActions.classList.remove("hidden");
  } else if (stage === "recording") {
    els.orb.classList.add("listening");
    els.phaseLabel.textContent = "Listening — tell me the issue";
    els.voiceRecordingActions.classList.remove("hidden");
  } else if (stage === "recorded") {
    els.phaseLabel.textContent = "Voice captured — ready to forward";
    els.voiceIdleActions.classList.remove("hidden");
  } else {
    els.phaseLabel.textContent = "Ready to take your message";
    els.voiceIdleActions.classList.remove("hidden");
  }
}

function stopSpeech() {
  if ("speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

function speakText(text, onDone) {
  if (!("speechSynthesis" in window)) {
    if (onDone) onDone();
    return;
  }
  stopSpeech();
  const utter = new SpeechSynthesisUtterance(text);
  utter.rate = 0.98;
  utter.pitch = 1.0;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    if (onDone) onDone();
  };
  utter.onend = finish;
  utter.onerror = finish;
  window.speechSynthesis.speak(utter);
  // Safety fallback in case a mobile browser swallows onend
  const approxMs = Math.min(Math.max(text.length * 85, 3500), 16000);
  setTimeout(finish, approxMs);
}

function pickAudioMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return "";
}

function formatTimer(seconds) {
  const m = String(Math.floor(seconds / 60)).padStart(2, "0");
  const s = String(seconds % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function startRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) return;

  try {
    const rec = new SpeechRecognition();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || "en-US";
    state.baseTranscript = els.transcriptInput.value.trim();

    let finalChunk = "";
    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        if (res.isFinal) {
          finalChunk += `${res[0].transcript} `;
        } else {
          interim += res[0].transcript;
        }
      }
      const combined = [state.baseTranscript, finalChunk.trim(), interim.trim()]
        .filter(Boolean)
        .join(" ");
      els.transcriptInput.value = combined;
    };
    rec.onerror = () => {
      // Live transcription is optional; audio recording still succeeds.
    };
    rec.start();
    state.recognition = rec;
  } catch {
    state.recognition = null;
  }
}

function stopRecognition() {
  if (state.recognition) {
    try {
      state.recognition.stop();
    } catch {
      // ignore
    }
    state.recognition = null;
  }
}

function clearAudioPreview() {
  state.audioBlob = null;
  if (state.audioUrl) {
    URL.revokeObjectURL(state.audioUrl);
    state.audioUrl = null;
  }
  els.audioPreview.removeAttribute("src");
  els.audioPreviewWrap.classList.add("hidden");
}

async function startRecording() {
  showError("");
  stopSpeech();

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setVoiceStage("idle");
    els.voiceHint.textContent =
      "Microphone recording is not supported in this browser. Please type your message below.";
    switchTab("text");
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.mediaStream = stream;
    state.chunks = [];
    clearAudioPreview();

    const mimeType = pickAudioMimeType();
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    state.mediaRecorder = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) state.chunks.push(ev.data);
    };

    recorder.onstop = () => {
      const actualMime = recorder.mimeType || mimeType || "audio/webm";
      if (state.chunks.length > 0) {
        state.audioBlob = new Blob(state.chunks, { type: actualMime });
        state.audioUrl = URL.createObjectURL(state.audioBlob);
        els.audioPreview.src = state.audioUrl;
        els.audioPreviewWrap.classList.remove("hidden");
        setVoiceStage("recorded");
        els.voiceHint.textContent =
          "Review your audio or edit the transcript below, then tap Forward Message.";
      } else {
        setVoiceStage("idle");
      }
      if (state.mediaStream) {
        state.mediaStream.getTracks().forEach((t) => t.stop());
        state.mediaStream = null;
      }
    };

    recorder.start(250);
    state.isRecording = true;
    state.startedAt = Date.now();
    els.recTimer.textContent = "00:00";
    setVoiceStage("recording");
    els.voiceHint.textContent = "Speak clearly. Tap Stop Recording when you're done.";

    clearInterval(state.timerId);
    state.timerId = setInterval(() => {
      const secs = Math.floor((Date.now() - state.startedAt) / 1000);
      els.recTimer.textContent = formatTimer(secs);
      if (secs >= 180) stopRecording(); // auto-stop at 3 min
    }, 500);

    startRecognition();
  } catch (err) {
    setVoiceStage("idle");
    const msg =
      err?.name === "NotAllowedError"
        ? "Microphone permission was denied. You can allow mic access or switch to Type Instead."
        : "Could not access microphone. You can still type your message below.";
    showError(msg);
  }
}

function stopRecording() {
  if (!state.isRecording) return;
  state.isRecording = false;
  clearInterval(state.timerId);
  stopRecognition();
  if (state.mediaRecorder && state.mediaRecorder.state !== "inactive") {
    try {
      state.mediaRecorder.stop();
    } catch {
      // ignore
    }
  }
}

function switchTab(mode) {
  const isVoice = mode === "voice";
  els.tabVoice.classList.toggle("active", isVoice);
  els.tabVoice.setAttribute("aria-selected", String(isVoice));
  els.tabText.classList.toggle("active", !isVoice);
  els.tabText.setAttribute("aria-selected", String(!isVoice));
  els.voicePane.classList.toggle("hidden", !isVoice);
  els.transcriptLabel.textContent = isVoice
    ? "What is the issue? (Live transcript / editable)"
    : "Type your message";
}

function prefillFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const from = params.get("from") || params.get("phone") || params.get("caller");
  if (from) {
    els.callerPhone.value = from.trim().slice(0, 32);
  }
}

async function loadStatus() {
  try {
    const res = await fetch("/api/status", { cache: "no-store" });
    if (!res.ok) throw new Error("status failed");
    const data = await res.json();
    state.ownerName = data.ownerName || "User";
    state.greeting = data.greeting || state.greeting;
    state.busy = Boolean(data.busy);

    els.ownerTitle.textContent = `${state.ownerName}'s Call Assistant`;
    els.greetingText.textContent = state.busy
      ? state.greeting
      : `${state.ownerName} appears to be available right now. You can call directly, or still leave a quick message below.`;

    els.statusPill.classList.remove("busy", "free");
    els.statusPill.classList.add(state.busy ? "busy" : "free");
    els.statusText.textContent = state.busy ? "Currently Busy" : "Available Now";
  } catch {
    els.greetingText.textContent = state.greeting;
    els.statusText.textContent = "Call Screening";
  }
}

// Event Wiring
els.tabVoice.addEventListener("click", () => switchTab("voice"));
els.tabText.addEventListener("click", () => {
  stopSpeech();
  stopRecording();
  switchTab("text");
});

els.startAssistantBtn.addEventListener("click", () => {
  showError("");
  setVoiceStage("speaking");
  speakText(state.greeting, () => {
    if (els.voiceSpeakingActions.classList.contains("hidden")) return;
    startRecording();
  });
});

els.directRecordBtn.addEventListener("click", startRecording);
els.skipGreetingBtn.addEventListener("click", startRecording);
els.stopRecordBtn.addEventListener("click", stopRecording);
els.reRecordBtn.addEventListener("click", startRecording);

for (const btn of els.urgencyButtons) {
  btn.addEventListener("click", () => {
    state.urgency = btn.dataset.urgency || "NORMAL";
    for (const b of els.urgencyButtons) {
      b.classList.toggle("active", b === btn);
    }
  });
}

els.messageForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("");
  if (state.isRecording) {
    stopRecording();
    // Give MediaRecorder onstop a brief moment to assemble the Blob
    await new Promise((r) => setTimeout(r, 250));
  }
  stopSpeech();

  const transcript = els.transcriptInput.value.trim();
  if (!transcript && !state.audioBlob) {
    showError("Please record a voice message or type what the issue is first.");
    return;
  }

  els.submitBtn.disabled = true;
  els.submitBtn.textContent = "Forwarding...";

  try {
    const form = new FormData();
    form.append("callerName", els.callerName.value.trim());
    form.append("callerPhone", els.callerPhone.value.trim());
    form.append("transcript", transcript);
    form.append("urgency", state.urgency);
    if (state.audioBlob) {
      form.append("audio", state.audioBlob, "voice-message.webm");
    }

    const res = await fetch("/api/message", {
      method: "POST",
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Could not send message. Please try again.");
    }

    els.intakeView.classList.add("hidden");
    els.successView.classList.remove("hidden");
    els.resultUrgency.textContent = data.urgency || state.urgency;
    els.resultUrgency.className = `badge ${data.urgency || state.urgency}`;

    if (data.reason) {
      els.resultReason.textContent = data.reason;
      els.resultReasonRow.classList.remove("hidden");
    } else {
      els.resultReasonRow.classList.add("hidden");
    }

    if (data.summary) {
      els.resultSummary.textContent = data.summary;
      els.resultSummaryRow.classList.remove("hidden");
    } else {
      els.resultSummaryRow.classList.add("hidden");
    }

    els.resultTranscript.textContent = data.transcript || transcript || "(Voice recording sent)";
    els.resultNote.textContent = data.note || "";

    speakText(`Got it! I have forwarded your message to ${state.ownerName}. Thank you.`);
  } catch (err) {
    showError(err.message || "Failed to forward message.");
  } finally {
    els.submitBtn.disabled = false;
    els.submitBtn.textContent = "Forward Message";
  }
});

els.sendAnotherBtn.addEventListener("click", () => {
  stopSpeech();
  clearAudioPreview();
  els.transcriptInput.value = "";
  setVoiceStage("idle");
  els.successView.classList.add("hidden");
  els.intakeView.classList.remove("hidden");
});

prefillFromUrl();
loadStatus();
