// 16-bit mono WAV, the simplest format macOS can read.
function wavOf(chunks: Float32Array[], rate: number) {
  const count = chunks.reduce((n, c) => n + c.length, 0),
    bytes = new Uint8Array(44 + count * 2),
    view = new DataView(bytes.buffer);
  const word = (at: number, text: string) =>
    [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF");
  view.setUint32(4, 36 + count * 2, true);
  word(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  word(36, "data");
  view.setUint32(40, count * 2, true);
  let at = 44;
  for (const chunk of chunks)
    for (const value of chunk) {
      view.setInt16(at, Math.max(-1, Math.min(1, value)) * 32767, true);
      at += 2;
    }
  return bytes;
}
// Records until the returned function is called. It gives the sound back.
async function recordVoice(
  heard: (seconds: number, loud: number) => void,
  full: () => void,
) {
  const longest = 30 * 60;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: false },
  });
  const audio = new AudioContext({ sampleRate: 16000 }),
    source = audio.createMediaStreamSource(stream),
    tap = audio.createScriptProcessor(4096, 1, 1),
    chunks: Float32Array[] = [];
  let samples = 0;
  tap.onaudioprocess = (e) => {
    const data = e.inputBuffer.getChannelData(0).slice();
    chunks.push(data);
    samples += data.length;
    const seconds = Math.floor(samples / audio.sampleRate);
    const loud = Math.sqrt(data.reduce((s, x) => s + x * x, 0) / data.length);
    heard(seconds, Math.min(1, loud * 6));
    if (seconds >= longest) full();
  };
  source.connect(tap);
  tap.connect(audio.destination);
  return () => {
    tap.onaudioprocess = null;
    source.disconnect();
    tap.disconnect();
    for (const track of stream.getTracks()) track.stop();
    const { sampleRate } = audio;
    audio.close();
    return wavOf(chunks, sampleRate);
  };
}
function setupDictation({
  api,
  context,
  insert,
  create,
}: {
  api: Window["plume"];
  context: () => { note: boolean; private: boolean };
  insert: (text: string) => void;
  create: (body: string, localOnly: boolean) => Promise<boolean>;
}) {
  const el = <T extends string>(id: T) =>
    document.getElementById(id) as Control<T>;
  const dialog = el("dictation"),
    text = el("dictText"),
    engine = el("dictEngine");
  let stop: (() => Uint8Array) | null = null,
    turn = 0,
    raw = "",
    busy = false;
  const say = (value = "") => {
    el("dictState").textContent = value;
  };
  const reason = (error: Error) =>
    error.message.replace(/^Error invoking remote method '\w+': (?:Error: )?/, "");
  function draw(step: "wait" | "record" | "read" | "review") {
    el("dictRecord").hidden = step !== "record";
    el("dictReview").hidden = step !== "review";
    el("dictStop").hidden = step !== "record";
    el("dictInsert").hidden = el("dictNew").hidden = step !== "review";
    el("dictInsert").disabled = busy || !context().note || !text.value.trim();
    el("dictNew").disabled = busy || !text.value.trim();
    el("dictClean").disabled =
      engine.disabled = busy || !engine.options.length || !text.value.trim();
    el("dictCleanRow").hidden = !engine.options.length;
    el("dictRaw").hidden = busy || !raw || raw === text.value;
    text.readOnly = busy;
  }
  async function open(): Promise<void> {
    if (dialog.open) return;
    const token = ++turn;
    raw = text.value = "";
    busy = false;
    el("dictTime").textContent = "0:00";
    el("dictLevel").value = 0;
    el("dictLocal").checked = context().private;
    engine.replaceChildren();
    say("Ouverture du micro…");
    draw("wait");
    dialog.showModal();
    try {
      const ready = await recordVoice((seconds, loud) => {
        el("dictTime").textContent =
          Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
        el("dictLevel").value = loud;
      }, finish);
      if (token !== turn) {
        ready();
        return;
      }
      stop = ready;
      say("Parle, Plume écoute. Rien ne quitte ce Mac.");
      draw("record");
    } catch (e) {
      if (token === turn)
        say(
          e.name === "NotAllowedError"
            ? "Micro refusé. Autorise Plume dans Réglages Système → Confidentialité et sécurité → Microphone."
            : "Micro indisponible. " + e.message,
        );
      return;
    }
    // Only models of this Mac may tidy up what was said.
    const providers = await api.aiEngines().catch((): import("./ai").Provider[] => []);
    if (token !== turn) return;
    const models = providers
      .flatMap((p) => p.models)
      .filter((m) => m.local)
      .sort((a, b) => (a.size || 0) - (b.size || 0));
    engine.replaceChildren(...models.map((m) => new Option(m.label, m.id)));
    if (models.some((m) => m.id === localStorage.dictEngine))
      engine.value = localStorage.dictEngine;
  }
  async function finish() {
    if (!stop) return;
    const token = turn,
      wav = stop();
    stop = null;
    draw("read");
    say(
      "Transcription sur ce Mac… La toute première fois, macOS peut télécharger la voix française.",
    );
    try {
      const heard = await api.transcribe(wav);
      if (token !== turn) return;
      raw = text.value = heard;
      say("Relis avant de garder. L’enregistrement a été effacé.");
      draw("review");
      text.focus();
    } catch (e) {
      if (token === turn) say(reason(e));
    }
  }
  el("dictClean").onclick = async () => {
    const token = turn;
    busy = true;
    draw("review");
    say("Mise en forme sur ce Mac…");
    try {
      const { text: tidy, cut } = await api.aiRun({
        run: -1,
        engine: engine.value,
        action: "dictation",
        text: text.value,
        title: "",
        instruction: "",
        source: "",
      });
      if (token !== turn) return;
      text.value = tidy;
      localStorage.dictEngine = engine.value;
      say(
        cut
          ? "Texte coupé par le modèle : la fin manque."
          : "Mis en forme. Relis avant de garder.",
      );
    } catch (e) {
      if (token === turn) say(reason(e));
    } finally {
      if (token === turn) {
        busy = false;
        draw("review");
      }
    }
  };
  el("dictRaw").onclick = () => {
    text.value = raw;
    draw("review");
  };
  text.oninput = () => draw("review");
  el("dictStop").onclick = finish;
  el("dictCancel").onclick = () => dialog.close();
  el("dictInsert").onclick = () => {
    const value = text.value.trim();
    dialog.close();
    insert(value);
  };
  el("dictNew").onclick = async () => {
    const value = text.value.trim();
    const first = /^# \S/.test(value)
      ? ""
      : "# Dictée du " +
        new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long" }) +
        "\n\n";
    busy = true;
    draw("review");
    if (await create(first + value + "\n", el("dictLocal").checked)) dialog.close();
    else {
      busy = false;
      draw("review");
      say("La note n’a pas été créée.");
    }
  };
  // However the window closes, the microphone stops.
  dialog.addEventListener("close", () => {
    turn++;
    stop?.();
    stop = null;
    if (busy) api.aiStop();
    busy = false;
    raw = text.value = "";
  });
  return open;
}
