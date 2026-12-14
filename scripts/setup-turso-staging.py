"""Grant local integration tests temporary access to a dedicated Turso database."""
import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--signup", action="store_true", help="Create a new Turso account")
    args = parser.parse_args()
    cli = shutil.which("turso") or str(Path.home() / ".local/bin/turso")
    db = "keyvault-staging"
    directory = Path.home() / ".config/keyvault"
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=directory) as temp:
        # Keep the platform session separate from any regular Turso CLI config.
        def run(*command, capture=False):
            result = subprocess.run([cli, "--config-path", temp, *command], check=True,
                                    text=True, stdout=subprocess.PIPE if capture else None)
            return result.stdout.strip() if capture else None

        run("auth", "signup" if args.signup else "login")
        run("auth", "whoami")
        print(f"Use {db} only for synthetic tests. Check your plan before creating it.")
        choice = input("Type create for a new database or renew for an existing staging database > ").strip()
        if choice == "create":
            run("db", "create", db, "--wait")
        elif choice != "renew":
            raise SystemExit("Cancelled.")
        url = run("db", "show", db, "--url", capture=True)
        if not re.fullmatch(r"(libsql|https)://[a-zA-Z0-9.-]+\.turso\.io/?", url):
            raise SystemExit("Unexpected database URL. No token saved.")
        token = run("db", "tokens", "create", db, "--expiration", "7d", capture=True)
        if not re.fullmatch(r"[a-zA-Z0-9._-]+", token):
            raise SystemExit("Unexpected token format. No token saved.")
        with tempfile.NamedTemporaryFile(mode="w", dir=temp, delete=False) as env:
            env.write(f"TURSO_DATABASE_URL={url}\nTURSO_AUTH_TOKEN={token}\n")
        os.replace(env.name, directory / "turso-staging.env")
    print("Staging access saved for seven days. Return to chat and say ready.")


if __name__ == "__main__":
    main()
