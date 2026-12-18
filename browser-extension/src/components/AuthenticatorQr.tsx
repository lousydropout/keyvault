import { useEffect, useRef, useState } from "react";
import encode from "qr";
import type { PasswordAdditionCred } from "@/utils/credentials";
import { sessionExpired, sessionId } from "@/utils/localVault";
import { loginEntry, setupLink } from "@/utils/otpTransfer";
import { SensitiveExport } from "./SensitiveExport";
import { Button } from "./ui/button";

export function AuthenticatorQr({ login }: { login: PasswordAdditionCred }) {
  const [shown, setShown] = useState<{ pixels: boolean[][]; session: number; until: number }>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const hide = () => setShown(undefined);
  useEffect(() => {
    if (!shown) return;
    const { pixels, session, until } = shown;
    const node = canvas.current!;
    const ctx = node.getContext("2d")!;
    const size = node.width = node.height = pixels.length * 4;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "black";
    pixels.forEach((row, y) => row.forEach((dark, x) => {
      if (dark) ctx.fillRect(4 * x, 4 * y, 4, 4);
    }));
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
    const timer = setInterval(() => {
      if (Date.now() >= until || sessionExpired() || sessionId() !== session) hide();
    }, 200);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("blur", hide);
    window.addEventListener("keydown", escape);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("blur", hide);
      window.removeEventListener("keydown", escape);
      ctx.clearRect(0, 0, size, size);
    };
  }, [shown]);
  if (!shown) return <SensitiveExport qr download={() => {
    if (document.hidden || !document.hasFocus()) throw new Error();
    const pixels = encode(setupLink(loginEntry(login)), "raw", { border: 4 });
    setShown({ pixels, session: sessionId(), until: Date.now() + 30000 });
  }} />;
  return <div className="space-y-2">
    <canvas aria-label="Authenticator setup QR" ref={canvas} className="w-full max-w-xs mx-auto" style={{ imageRendering: "pixelated" }} />
    <p className="hint">Scan in your other app. Check a code before removing the original. Hides after 30 seconds.</p>
    {login.otp?.type === "hotp" && <p className="hint text-amber-200">Next counter {login.otp.counter}. Use only one app to generate HOTP codes.</p>}
    <Button type="button" className="w-full" variant="outline" onClick={hide}>Hide QR</Button>
  </div>;
}
