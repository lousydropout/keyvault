/** @jsxImportSource @solidjs/web */
import { createOtpEditor } from "@/side_panel/otp.solid";
import type { Otp } from "@/utils/otp";

export function Editor(original?: Otp) {
  const otp = createOtpEditor(original);
  return <>{otp.field}<button disabled={!otp.valid}>{otp.value ? "Save code" : "Save without code"}</button></>;
}
