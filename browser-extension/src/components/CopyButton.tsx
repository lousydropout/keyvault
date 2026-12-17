import { useEffect, useState } from "react";
import { Check, Copy, AlertCircle } from "lucide-react";

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 1800);
    return () => clearTimeout(timer);
  }, [message]);
  return <button type="button" className="icon-button relative" aria-label={label} title={label}
    disabled={!value} onClick={async () => {
      try { await navigator.clipboard.writeText(value); setMessage("Copied"); }
      catch { setMessage("Copy failed"); }
    }}>
    {message === "Copied" ? <Check size={16} className="text-emerald-300" /> :
      message ? <AlertCircle size={16} /> : <Copy size={16} />}
    {message && <span role="status" className="absolute z-10 right-full whitespace-nowrap text-xs bg-secondary shadow-xl rounded-md px-2 py-1 text-foreground">{message}</span>}
  </button>;
}
