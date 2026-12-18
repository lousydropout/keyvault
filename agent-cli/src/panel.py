"""Local review window. Its only authority is the child pipe to this session."""
from datetime import datetime
import json
import queue
import sys
import threading
import tkinter as tk

BG, PAPER, INK, MUTED = "#eff2f1", "#ffffff", "#142b29", "#506762"
GREEN, RED, LINE = "#126756", "#a12a36", "#dde6e2"
FONT = "DejaVu Sans"
EVENTS = queue.Queue()


def receive():
    try:
        for line in sys.stdin:
            EVENTS.put(json.loads(line))
    finally:
        EVENTS.put(None)


def label(parent, text, size=10, color=INK, weight="normal", **kwargs):
    return tk.Label(parent, text=text, fg=color, bg=parent["bg"], anchor="w",
                    font=(FONT, size, weight), padx=0, pady=0, **kwargs)


def button(parent, text, action, fg, bg):
    return tk.Button(parent, text=text, command=action, font=(FONT, 10, "bold"),
                     bg=bg, fg=fg, activebackground=INK, activeforeground=PAPER,
                     cursor="hand2", bd=0, highlightthickness=0, padx=16, pady=10)


def describe(tool):
    scope = tool["scope"]
    if tool["name"] == "github_get_checks":
        return "GitHub checks", scope["repo"] + "  @  " + scope["ref"]
    return "Vercel deployments", scope["project"] + ("  /  " + scope["team"] if "team" in scope else "")


class Panel:
    def __init__(self, root, grant):
        self.root = root
        self.expires = datetime.fromisoformat(grant["expiresAt"].replace("Z", "+00:00")).timestamp()
        self.tools = {tool["name"]: describe(tool) for tool in grant["tools"]}
        root.title("Keyvault  ·  Agent access")
        root.configure(bg=BG)
        root.minsize(550, 540)
        root.protocol("WM_DELETE_WINDOW", self.revoke)
        top = tk.Frame(root, bg=INK, padx=24, pady=18)
        top.pack(fill="x")
        label(top, "Keyvault", 15, PAPER, "bold").pack(side="left")
        mode = "OFFLINE DEMO" if grant["demo"] else "READ ONLY"
        label(top, mode, 9, "#a0e7c8", "bold").pack(side="right")
        body = tk.Frame(root, bg=BG, padx=24, pady=20)
        body.pack(fill="both", expand=True)
        line = tk.Frame(body, bg=BG)
        line.pack(fill="x")
        label(line, grant["agent"], 19, weight="bold").pack(side="left")
        self.timer = label(line, "", 10, GREEN, "bold")
        self.timer.pack(side="right")
        mode = "Review each request" if grant["review"] else "Reads preapproved for this session"
        label(body, mode, color=MUTED).pack(fill="x", pady=(3, 15))
        self.demo = grant["demo"]
        self.simulating = False
        self.busy = False
        self.choices = []
        if self.demo:
            self.selection = tk.StringVar(root, value=next(iter(self.tools)))
        for operation, (name, target) in self.tools.items():
            card = tk.Frame(body, bg=PAPER, padx=16, pady=10)
            card.pack(fill="x", pady=(0, 2))
            if self.demo:
                choice = tk.Radiobutton(card, text=name, value=operation, variable=self.selection,
                                        bg=PAPER, fg=GREEN, selectcolor=PAPER, activebackground=PAPER,
                                        anchor="w", font=(FONT, 10, "bold"), cursor="hand2",
                                        highlightthickness=0, bd=0, padx=0, pady=0)
                choice.pack(fill="x")
                self.choices.append(choice)
            else:
                label(card, name, 10, GREEN, "bold").pack(fill="x")
            label(card, target, wraplength=440, justify="left").pack(
                fill="x", padx=(22 if self.demo else 0, 0), pady=(4, 0))
        if self.demo:
            bar = tk.Frame(body, bg=BG)
            bar.pack(fill="x", pady=(14, 0))
            self.simulate = button(bar, "Simulate agent request", self.request, PAPER, GREEN)
            self.simulate.pack(side="left")
            self.feedback = label(bar, "Try the selected service with sample data.",
                                  color=MUTED, wraplength=245, justify="left")
            self.feedback.pack(side="left", padx=(14, 0))
        self.notice = label(body, "Waiting for requests", 12, weight="bold")
        self.notice.pack(fill="x", pady=(18, 10))
        actions = tk.Frame(body, bg=BG)
        actions.pack(fill="x", pady=(0, 18))
        self.deny = button(actions, "Deny", None, INK, LINE)
        self.deny.pack(side="left", padx=(0, 8))
        self.allow = button(actions, "Approve once", None, PAPER, GREEN)
        self.allow.pack(side="left")
        self.clear()
        button(actions, "Revoke access", self.revoke, RED, PAPER).pack(side="right")
        label(body, "Session activity", 10, MUTED, "bold").pack(fill="x")
        self.log = tk.Listbox(body, height=5, font=(FONT, 10), bg=BG, fg=INK,
                              highlightthickness=0, bd=0, activestyle="none", exportselection=False)
        self.log.pack(fill="both", expand=True, pady=(8, 0))
        self.tick()

    def request(self):
        self.simulating = True
        self.refresh_simulator()
        self.feedback.configure(text="Request sent")
        print("simulate", self.selection.get(), flush=True)

    def refresh_simulator(self):
        enabled = not self.busy and not self.simulating
        state = "normal" if enabled else "disabled"
        self.simulate.configure(state=state, bg=GREEN if enabled else LINE, disabledforeground=MUTED)
        for choice in self.choices:
            choice.configure(state=state)

    def show_result(self, reply):
        if not reply["ok"]:
            message = {
                "denied": "No data shared with the agent.",
                "busy": "Finish the current request first.",
                "rate_limited": "Request limit reached. Try again in a minute.",
            }.get(reply["error"], "Request unavailable.")
        elif "counts" in reply["result"]:
            counts = reply["result"]["counts"]
            message = f'GitHub checks · {counts["success"]} passed, {counts["failure"]} failed'
        else:
            message = "Vercel · " + ", ".join(reply["result"]["states"])
        self.feedback.configure(text=message)
        self.simulating = False
        self.refresh_simulator()

    def clear(self):
        for control in (self.allow, self.deny):
            control.configure(state="disabled", bg=LINE, disabledforeground=MUTED)

    def decide(self, answer, request):
        self.clear()
        print(answer, request, flush=True)

    def revoke(self):
        print("revoke", flush=True)
        self.root.destroy()

    def update(self, event):
        if self.demo and "simulation" in event:
            self.show_result(event["simulation"])
            return
        title, _ = self.tools[event["operation"]]
        outcome = event["outcome"]
        if self.demo:
            self.busy = outcome in ("requested", "approved")
            self.refresh_simulator()
            if outcome == "requested":
                self.feedback.configure(text="Approve or deny within 30 seconds.")
            elif not self.simulating:
                self.feedback.configure(text="Try the selected service with sample data.")
        self.log.insert(0, f'{datetime.now():%H:%M:%S}     {title}    ·    {outcome}')
        self.log.delete(100, tk.END)
        if outcome == "requested":
            self.notice.configure(text="Allow access to " + title + "?")
            request = event["id"]
            self.allow.configure(state="normal", bg=GREEN, command=lambda: self.decide("approve", request))
            self.deny.configure(state="normal", command=lambda: self.decide("deny", request))
        else:
            self.clear()
            self.notice.configure(text=title + "  ·  " + outcome.capitalize())

    def tick(self):
        while not EVENTS.empty():
            event = EVENTS.get_nowait()
            if event is None:
                self.root.destroy()
                return
            self.update(event)
        seconds = max(0, int(self.expires - datetime.now().timestamp()))
        self.timer.configure(text=f"Expires in {seconds // 60:02d}:{seconds % 60:02d}")
        self.root.after(100, self.tick)


if __name__ == "__main__":
    grant = json.loads(sys.stdin.readline())
    window = tk.Tk()
    threading.Thread(target=receive, daemon=True).start()
    panel = Panel(window, grant)
    window.mainloop()
