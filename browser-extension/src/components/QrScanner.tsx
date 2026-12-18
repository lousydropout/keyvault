import { useWorkflow } from "../hooks/useWorkflow";
import { scannerMachine } from "../machines/settings.machine";
import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Monitor } from "lucide-react";
import decode from "qr/decode.js";
import { Button } from "./ui/button";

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

export function QrScanner({ onRead }: { onRead: (text: string) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [flow, transition] = useWorkflow(scannerMachine);
  const busy = flow.value === "idle" ? undefined : flow.value;
  const [error, setError] = useState("");
  const active = useRef<AbortController>();
  useEffect(() => () => active.current?.abort(), []);

  function start(mode: keyof typeof messages) {
    active.current?.abort();
    const controller = active.current = new AbortController();
    setError("");
    transition({ type: mode });
    return controller.signal;
  }

  function stop(message = "") {
    active.current?.abort();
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
        onRead(text);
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
      const player = video.current!;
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
        onRead(text);
      }
      frame();
    } catch { fail(); }
  }

  return <div className="space-y-2">
    <video className={busy === "camera" ? "w-full rounded-lg" : "hidden"} ref={video} muted playsInline />
    {busy ? <>
      <p role="status" className="hint">{messages[busy]}</p>
      <Button variant="outline" className="w-full" type="button" onClick={() => stop()}>Cancel scan</Button>
    </> : <>
      <p className="hint">Scan one QR locally. Share only the setup tab. Capture stops on detection or after 45 seconds.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" type="button" onClick={() => scan(false)}><Monitor size={15}/>Scan tab</Button>
        <Button variant="outline" type="button" onClick={() => scan(true)}><Camera size={15}/>Camera</Button>
        <Button variant="outline" type="button" onClick={() => file.current?.click()}><ImagePlus size={15}/>QR image</Button>
      </div>
      <input type="file" hidden ref={file} aria-label="Choose QR image" accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={event => {
          const image = event.target.files?.[0];
          event.target.value = "";
          if (image) void load(image);
        }} />
    </>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
