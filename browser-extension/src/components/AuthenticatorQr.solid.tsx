/** @jsxImportSource @solidjs/web */
import { mountSolid } from "./mountSolid";
import { createSignal, createEffect, Show } from "solid-js";
import encode from "qr";
import { openOtp, type LoginSummary } from "@/utils/loginIndex";
import { sessionExpired, sessionId } from "@/utils/localVault";
import { loginEntry, setupLink } from "@/utils/otpTransfer";
import { SensitiveExport } from "./SensitiveExport.solid";
import { Button } from "./controls.solid";

export type Props = { login: LoginSummary };
export function AuthenticatorQr(props: Props) {
  const [shown, setShown] = createSignal<{ pixels: boolean[][]; counter?: string; session: number; until: number }>();
  let canvas!: HTMLCanvasElement;
  const hide = () => setShown(undefined);
  createEffect(shown, value => {
    if (!value) return;
    const { pixels, session, until } = value;
    const node = canvas;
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
  });
  const prepare = async () => {
    const login = props.login;
    if (document.hidden || !document.hasFocus()) throw new Error();
    const otp = await openOtp(login);
    const pixels = encode(setupLink(loginEntry({ url: login.url, username: login.username, otp })), "raw", { border: 4 });
    const counter = otp.type === "hotp" ? otp.counter : undefined;
    return () => {
      if (document.hidden || !document.hasFocus()) throw new Error();
      setShown({ pixels, counter, session: sessionId(), until: Date.now() + 30000 });
    };
  };
  return <Show when={shown()} fallback={<SensitiveExport qr prepare={prepare} />}>
    <div class="space-y-2">
    <canvas aria-label="Authenticator setup QR" ref={node => { canvas = node; }} class="w-full max-w-xs mx-auto" style={{ "image-rendering": "pixelated" }} />
    <p class="hint">Scan in your other app. Check a code before removing the original. Hides after 30 seconds.</p>
    {shown()?.counter !== undefined && <p class="hint text-amber-200">Next counter {shown()?.counter}. Use only one app to generate HOTP codes.</p>}
    <Button type="button" class="w-full" variant="outline" onClick={hide}>Hide QR</Button>
    </div>
  </Show>;
}

export const mountAuthenticatorQr = mountSolid<Props>(props => <AuthenticatorQr {...props()} />);
