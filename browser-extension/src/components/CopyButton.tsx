import { useEffect, useState } from "react";
import { Check, Copy, AlertCircle } from "lucide-react";

export function CopyButton({ value, label, text }: { value: string | (() => Promise<string>); label: string; text?: string }) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 1800);
    return () => clearTimeout(timer);
  }, [message]);
  return <button type="button" className={text ? "text-action shrink-0 flex items-center gap-1 py-2" : "icon-button relative"} aria-label={label} title={label}
    disabled={!value} onClick={async event => {
      try {
        const button = event.currentTarget;
        const text = typeof value === "string" ? value : await value();
        if (button.isConnected) await navigator.clipboard.writeText(text);
        setMessage("Copied");
      }
      catch { setMessage("Copy failed"); }
    }}>
    {message === "Copied" ? <Check size={16} className="text-emerald-300" /> :
      message ? <AlertCircle size={16} /> : <Copy size={16} />}
    {text && <span role="status">{message || text}</span>}
    {!text && message && <span role="status" className="absolute z-10 right-full whitespace-nowrap text-xs bg-secondary shadow-xl rounded-md px-2 py-1 text-foreground">{message}</span>}
  </button>;
}
