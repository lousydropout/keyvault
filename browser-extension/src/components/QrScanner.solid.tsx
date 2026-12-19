/** @jsxImportSource @solidjs/web */
import { revealError } from "./panelFocus";
import { createSignal, onCleanup } from "solid-js";
import { createActor } from "xstate";
import { createWorkflow } from "./solidActor";
import { scannerMachine } from "../machines/settings.machine";
import { Button, Icon } from "./controls.solid";
import decode from "qr/decode.js";

function read(source: CanvasImageSource, w: number, h: number) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 2560 / Math.max(w, h));
  const width = canvas.width = Math.round(scale * w);
  const height = canvas.height = Math.round(scale * h);
  const ctx = canvas.getContext("2d", { alpha: false })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return decode(ctx.getImageData(0, 0, width, height));
}

const messages = {
  camera: "Point your camera at one QR code.",
  display: "Share only the setup tab. Keep one QR code visible.",
  image: "Reading image…",
};

export type Props = { onRead: (text: string) => void };
export function QrScanner(props: Props) {
  let file!: HTMLInputElement;
  let video!: HTMLVideoElement;
  const { state, transition } = createWorkflow(createActor(scannerMachine));
  const busy = () => state().value !== "idle";
  const message = () => {
    const mode = state().value;
    return mode === "idle" ? "" : messages[mode];
  };
  const [error, setError] = createSignal("");
  let source: keyof typeof messages;
  const triggers: Partial<Record<keyof typeof messages, HTMLButtonElement>> = {};
  let active: AbortController | undefined;
  onCleanup(() => active?.abort());

  function start(mode: keyof typeof messages) {
    active?.abort();
    source = mode;
    const controller = active = new AbortController();
    setError("");
    transition({ type: mode });
    return controller.signal;
  }

  function stop(message = "") {
    active?.abort();
    transition({ type: "STOP" });
    setError(message);
  }

  async function load(image: File) {
    const signal = start("image");
    try {
      if (image.size > 8 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(image.type))
        throw new Error();
      const bitmap = await createImageBitmap(image);
      try {
        if (signal.aborted) return;
        const text = read(bitmap, bitmap.width, bitmap.height);
        stop();
        props.onRead(text);
      } finally { bitmap.close(); }
    } catch {
      if (!signal.aborted) stop("Choose a clear image of one QR code, up to 8 MB. Try cropping closer.");
    }
  }

  async function scan(camera: boolean) {
    const signal = start(camera ? "camera" : "display");
    const fail = () => { if (!signal.aborted) stop("Scan stopped. Try again or choose a QR image."); };
    const timeout = window.setTimeout(fail, 45000);
    signal.addEventListener("abort", () => clearTimeout(timeout));
    try {
      const stream = camera
        ? await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false })
        : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const release = () => stream.getTracks().forEach(track => track.stop());
      if (signal.aborted) return release();
      const player = video;
      let timer: number;
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        release();
        player.srcObject = null;
      });
      stream.getVideoTracks()[0].addEventListener("ended", fail, { signal });
      player.srcObject = stream;
      await player.play();
      function frame() {
        if (signal.aborted) return;
        let text;
        try { text = read(player, player.videoWidth, player.videoHeight); }
        catch { timer = window.setTimeout(frame, 350); return; }
        stop();
        props.onRead(text);
      }
      frame();
    } catch { fail(); }
  }

  return <div class="space-y-2">
    <video class={state().matches("camera") ? "w-full rounded-lg" : "hidden"} ref={node => { video = node; }} muted playsinline />
    {busy() ? <>
      <p role="status" class="hint">{message()}</p>
      <Button variant="outline" class="w-full" type="button" onClick={() => stop()}>Cancel scan</Button>
    </> : <>
      <p class="hint">Scan one QR locally. Share only the setup tab. Capture stops on detection or after 45 seconds.</p>
      <div class="flex flex-wrap gap-2">
        <Button variant="outline" type="button" ref={el => { triggers.display = el; }} onClick={() => scan(false)}><Icon name="monitor" size={15}/>Scan tab</Button>
        <Button variant="outline" type="button" ref={el => { triggers.camera = el; }} onClick={() => scan(true)}><Icon name="camera" size={15}/>Camera</Button>
        <Button variant="outline" type="button" ref={el => { triggers.image = el; }} onClick={() => file.click()}><Icon name="image" size={15}/>QR image</Button>
      </div>
      <input type="file" hidden ref={node => { file = node; }} aria-label="Choose QR image" accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={event => {
          const image = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (image) void load(image);
        }} />
    </>}
    {error() && <p role="alert" ref={message => revealError(message, () => triggers[source])}>{error()}</p>}
  </div>;
}
