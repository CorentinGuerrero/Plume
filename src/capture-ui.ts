function setupBar(capture: import("./capture-preload").CaptureBridge) {
  const el = <T extends HTMLElement>(id: string) =>
    document.getElementById(id) as T;
  const text = el<HTMLTextAreaElement>("text"),
    mic = el<HTMLButtonElement>("mic"),
    to = el<HTMLSelectElement>("to"),
    lock = el<HTMLButtonElement>("lock"),
    level = el<HTMLMeterElement>("level");
  let stop: (() => Uint8Array) | null = null,
    step: "idle" | "opening" | "recording" | "reading" = "idle",
    heard = "",
    turn = 0,
    saving = false,
    key = "",
    locked = false,
    dictation = false;

  const reason = (error: Error) =>
    error.message.replace(/^Error invoking remote method '[\w:]+': (?:Error: )?/, "");
  function draw(message = "") {
    document.body.dataset.step = step;
    mic.hidden = !dictation;
    mic.setAttribute("aria-pressed", String(step === "recording"));
    level.hidden = step !== "recording";
    text.readOnly = step === "reading" || saving;
    text.placeholder =
      step === "recording" ? "Parle, Plume écoute…" : "Note rapide…";
    lock.setAttribute("aria-pressed", String(locked));
    lock.title = locked
      ? "Gardée sur ce Mac, sans GitHub"
      : "Garder sur ce Mac, sans GitHub";
    lock.replaceChildren(icon(locked ? "lock" : "unlock"));
    el("hint").textContent =
      message ||
      {
        idle: dictation ? key + " pour parler" : "",
        opening: "Ouverture du micro…",
        recording: "Entrée enregistre · " + key + " pour relire",
        reading: "Transcription sur ce Mac…",
      }[step];
    fit();
  }
  function fit() {
    text.style.height = "auto";
    text.style.height = Math.min(300, text.scrollHeight) + "px";
    capture.height(el("bar").offsetHeight);
  }
  async function speak() {
    if (!dictation || step !== "idle" || saving) return;
    const token = ++turn;
    step = "opening";
    draw();
    try {
      const ready = await recordVoice((_, loud) => (level.value = loud), () => listen());
      if (token !== turn) {
        ready();
        return;
      }
      stop = ready;
      step = "recording";
      draw();
    } catch (e) {
      if (token !== turn) return;
      step = "idle";
      draw(
        e.name === "NotAllowedError"
          ? "Micro refusé. Autorise Plume dans Réglages Système → Confidentialité → Microphone."
          : "Micro indisponible.",
      );
    }
  }
  // Ends the recording and writes what was heard. False when there is nothing.
  async function listen() {
    if (!stop) return false;
    const token = turn,
      wav = stop();
    stop = null;
    step = "reading";
    draw();
    try {
      const words = await capture.transcribe(wav);
      if (token !== turn) return false;
      const before = text.value.trim();
      // Tidied up later only if nothing was typed by hand.
      heard = before === heard ? (heard ? heard + " " : "") + words : "";
      text.value = (before ? before + " " : "") + words;
      step = "idle";
      draw();
      text.focus();
      return true;
    } catch (e) {
      if (token !== turn) return false;
      step = "idle";
      draw(reason(e));
      return false;
    }
  }
  async function save() {
    if (saving || step === "opening" || step === "reading") return;
    if (step === "recording" && !(await listen())) return;
    const value = text.value.trim();
    if (!value) return hide();
    saving = true;
    draw();
    try {
      await capture.save({
        text: value,
        spoken: value === heard,
        locked,
        to: to.value === "note" ? "note" : "day",
      });
      reset();
    } catch (e) {
      saving = false;
      draw(reason(e));
    }
  }
  function silence() {
    turn++;
    stop?.();
    stop = null;
    step = "idle";
  }
  function reset() {
    silence();
    saving = false;
    // A lock is chosen for one capture, never kept by surprise nor forgotten.
    locked = false;
    text.value = heard = "";
    draw();
  }
  function hide() {
    reset();
    capture.hide();
  }
  capture.onShow(async () => {
    const state = await capture.state();
    ({ key, dictation } = state);
    if (!text.value) to.value = state.to;
    draw();
    text.focus();
  });
  capture.onAgain(() => {
    if (step === "recording") listen();
    else speak();
  });
  // Elsewhere, the window goes away but an unfinished text waits for you.
  capture.onBlur(() => {
    if (step === "idle" && !saving) capture.hide();
  });
  mic.onclick = () => (step === "recording" ? listen() : speak());
  lock.onclick = () => {
    locked = !locked;
    draw();
    text.focus();
  };
  to.onchange = () => text.focus();
  el("save").onclick = () => save();
  text.oninput = fit;
  document.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      hide();
    } else if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLSelectElement)
    ) {
      e.preventDefault();
      save();
    }
  });
  mic.append(icon("mic"));
  draw();
}
setupBar(window.capture);
