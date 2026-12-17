import { Eye, EyeOff } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { Input, type InputProps } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function useSecretVisibility(label: string, disabled = false) {
  const [revealed, setRevealed] = useState(false);
  const visible = revealed && !disabled;
  useLayoutEffect(() => {
    if (disabled) setRevealed(false);
    if (!visible) return;
    const hide = () => setRevealed(false);
    window.addEventListener("blur", hide);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("blur", hide);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [visible, disabled]);

  const action = (visible ? "Hide " : "Show ") + label.toLowerCase();
  const toggle = <button type="button" className="icon-button" aria-label={action} title={action}
    disabled={disabled} onMouseDown={event => event.preventDefault()}
    onClick={() => setRevealed(current => !current)}>
    {visible ? <EyeOff size={17} /> : <Eye size={17} />}
  </button>;
  return { visible, toggle };
}

type SecretInputProps = Omit<InputProps, "type"> & {
  id: string;
  label: string;
  externalLabel?: boolean;
};

export function SecretInput({ id, label, externalLabel, className, children, ...props }: SecretInputProps) {
  const { visible, toggle } = useSecretVisibility(label, props.disabled);
  return <div className="field">
    {!externalLabel && <label htmlFor={id}>{label}</label>}
    <div className="relative">
      <Input id={id} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
        {...props} type={visible ? "text" : "password"}
        className={cn(className, children ? "pr-[76px]" : "pr-11")} />
      <div className="absolute flex right-1 top-1">
        {toggle}
        {children}
      </div>
    </div>
  </div>;
}
