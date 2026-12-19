// A replacement page can inherit the scroll offset of the button that opened
// it. Wait for the old page to unmount, without moving an existing focus.
export function startPage(heading: HTMLHeadingElement) {
  queueMicrotask(() => {
    if (!heading.isConnected || document.activeElement !== document.body) return;
    if (window.scrollY) window.scrollTo(0, 0);
    if (document.hasFocus()) heading.focus({ preventScroll: true });
  });
}

// Scroll the warning and both choices into view together, not just the button.
export function focusCancel(cancel: HTMLButtonElement, review: HTMLElement) {
  cancel.focus({ preventScroll: true });
  review.scrollIntoView?.({ block: "nearest" });
}

// Disabled or replaced controls can leave focus on the document. Wait for the
// retry control to mount, and respect focus moved elsewhere during the request.
export function revealError(message: HTMLElement, retry?: () => HTMLElement | null | undefined) {
  queueMicrotask(() => {
    if (!message.isConnected || !document.hasFocus()) return;
    const active = document.activeElement;
    if (active === document.body) {
      const control = retry?.();
      if (control?.isConnected) control.focus();
    } else if (!message.id || !active?.getAttribute("aria-describedby")?.split(/\s+/).includes(message.id)) return;
    message.scrollIntoView?.({ block: "nearest" });
  });
}
