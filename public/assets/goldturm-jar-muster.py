"""Einmal auf der Homebox ausführen: ein echtes Source-Jar-Muster in die Turm-Matrix setzen."""
import fcntl
import hashlib
import json
from pathlib import Path
import os
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.request


WORKER = "https://campus.logge.top/assets/goldturm-jar-pattern.js"
SHA256 = "946db3f59a16d858b69ffca20239b6fac6050a9d205e43ce206fbc4001ef57e9"
PRIOR = "0adec585603b679755ca60e1f0b4614556fface9af5f2270ef03bd1aef367133"


def docker(*args, timeout=15):
    return subprocess.check_output(["docker", *args], text=True, timeout=timeout).strip()


def publish(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        temp = Path(f.name)
        try:
            f.write(data)
            f.flush()
            os.fchmod(f.fileno(), 0o644)
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)


def install():
    base = (Path.home() / "minecraft/atm10/data").resolve(strict=True)
    config = base / "kubejs/config"
    scripts = base / "kubejs/server_scripts/campus"
    if not (base / "server.properties").is_file() or not (config / "erebor-parallel.json").is_file():
        raise ValueError("Das aktive ATM10-Datenverzeichnis fehlt.")
    candidates = []
    for container in docker("ps", "-q").split():
        mounts = json.loads(docker("inspect", "--format", "{{json .Mounts}}", container))
        if any(m["Destination"] == "/data" and m["RW"] and Path(m["Source"]).resolve() == base for m in mounts):
            candidates.append(container)
    if len(candidates) != 1:
        raise ValueError("Minecraft-Container auf dem ATM10-Datenverzeichnis nicht eindeutig.")
    mc = candidates[0]
    docker("exec", mc, "which", "rcon-cli")
    with urllib.request.urlopen(WORKER, timeout=30) as response:
        script = response.read(32769)
    if hashlib.sha256(script).hexdigest() != SHA256:
        raise ValueError("Prüfsumme des Matrix-Helfers stimmt nicht.")
    target = scripts / "goldturm-jar-pattern.js"
    request = config / "goldturm-jar-request.json"
    result = config / "goldturm-jar-result.json"
    with (config / "goldturm-jar-install.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        current = hashlib.sha256(target.read_bytes()).hexdigest() if target.is_file() and not target.is_symlink() else None
        if target.is_symlink() or (target.exists() and current not in (SHA256, PRIOR)):
            raise ValueError("Abweichende Datei am Ziel. Vorgang angehalten.")
        if current != SHA256:
            publish(target, script)
        run = secrets.token_hex(16)
        publish(request, json.dumps({"run": run, "until": int(time.time()*1000) + 175000}).encode())
        try:
            print("Server lädt den Matrix-Helfer.", flush=True)
            print(docker("exec", mc, "rcon-cli", "minecraft:reload", timeout=100))
            for _ in range(70):
                if result.is_file():
                    try:
                        report = json.loads(result.read_bytes())
                    except json.JSONDecodeError:
                        report = {}
                    if report.get("run") == run:
                        if report.get("ok") is not True:
                            raise ValueError(report.get("message", "Muster konnte nicht gesetzt werden"))
                        print(report["message"])
                        print("Der Campus-Computer am Goldturm übernimmt die Bestellung für 46C.")
                        return
                time.sleep(1)
            raise ValueError("Keine Bestätigung vom Server. Musterstatus über den Campus prüfen.")
        finally:
            request.unlink(missing_ok=True)


if __name__ == "__main__":
    try:
        install()
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        sys.exit(str(exc))
