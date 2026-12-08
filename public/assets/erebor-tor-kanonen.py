"""Install the K19/K37 gate revision in the existing Homebox construction dispatcher."""
import math
import os
from pathlib import Path
import re
import subprocess
import sys


# V12 / E02_905. A rest job has a new name even when its bytes match the original.
REST = {
    'EREBOR_E02_REST_BAU_K19_X352_Y64_Z-10016_R5': '37b24e1a63cd870c42cb37827c2780dab5e581521db28fbe81ea0dca60f4a07b',
    'EREBOR_E02_REST_BAU_K19_X352_Y64_Z-9984_R5': '73205b8f536d92c29d7a65a494d53656525bab48b088478b6e7d610af63cec80',
    'EREBOR_E02_REST_BAU_K37_X352_Y64_Z-10112_R5': '941399240be9cdbb5bc705f5a7d039183fe07b763d9fbe689deff5fb554b1ed8',
    'EREBOR_E02_REST_AUSHUB_K37_X352_Y64_Z-10112_R5': '6a15513e67163631ffd6a2514731cf03c39105debd69ac67934d314a775229e6',
    'EREBOR_E02_REST_AUSHUB_K37_X384_Y64_Z-10080_R5': '59bc69904595f77828abcf6aa8f61adeadb4995eaa48b665f0edd0a3e41efa7f',
    'EREBOR_E02_REST_AUSHUB_K37_X384_Y64_Z-10112_R5': '14a3e02f1e475e49232fe6ddc26dc7ec4abe96cfb50510100425a45b31f15b1d',
}

# Inclusive local bounds of all non-structure_void cells, keyed by NBT SHA-256.
# The standard prepare and start paths independently verify that exact file.
OCCUPIED = {
    '9600f9882de5d77bd2a9cc826165275b7df71ffc5654d43fb586cdae5424493f': ((8,0,0), (31,23,31)),
    '58b520cf9004d676ab5adcdbd64374a5f2647b0fcc64628bdaa08c698d220b5b': ((0,8,0), (0,19,31)),
    'aa93704d165f2310f187c2df10b3497b478aa39b8683ba7c6d93a609a6993019': ((0,8,0), (0,19,31)),
    '963a52d0d0529d5273fc675d1293e89ef77dd0b014bdff8eb560bc28c6b34ed4': ((0,8,0), (0,19,31)),
    'd5ec74624992bce0041a1f9de3d3d0b97bc6c97dfd2d42e8124be289a64fee3f': ((0,10,0), (0,11,31)),
    'c66240544eeee692b8f8f6a846edc7d2b84c584f09fa7ce708251e72e4227274': ((0,8,0), (0,19,31)),
    '644ebf94d2a073c324f9efebbb6747680fdd55fb00ead0c5575b96721f93d607': ((13,0,0), (20,23,31)),
    'f73e55f6e7461d05887dd60dc60353f88df29498367ab83f81193241d03e2494': ((0,10,24), (0,11,31)),
    '58f62b43779c4c45caf5922bca2ede81780ce1f6f682ad7ab381cb630db7b3c5': ((0,8,24), (0,19,31)),
}
UPPER = re.compile(r'EREBOR_E02_(?:BAU|AUSHUB)_K19_X(352|384)_Y(160|192)_Z(-\d+)_R[56]')


def rest_spec(key, desired):
    name = desired.get('blueprint', '')
    if name not in REST:
        return None
    _, _, _, operation, site, x, y, z, _ = name.split('_')
    if key[:3] != site or desired.get('sha256') != REST[name]:
        raise ValueError('Standort oder Prüfsumme des Tor-Restplans abweichend.')
    anchor = [int(coord[1:]) for coord in (x, y, z)]
    return ('clear', anchor, 3) if operation == 'AUSHUB' else ('build', anchor, 2)


def reaches(key, desired, anchor, cannon):
    def distance_to_box(lo, hi):
        return math.hypot(*(max(abs(a+l-c), abs(a+h-c)) for a,l,h,c in zip(anchor,lo,hi,cannon)))

    if distance_to_box((0,0,0), (31,31,31)) < 256:
        return True
    name = UPPER.fullmatch(desired.get('blueprint', ''))
    bounds = OCCUPIED.get(desired.get('sha256'))
    return bool(key[:3] == 'K19' and name and list(map(int, name.groups())) == anchor
                and -10144 <= anchor[2] <= -9888 and bounds
                and math.dist(anchor, cannon) < 256 and distance_to_box(*bounds) < 256)


def update_rules(source):
    replacements = (
        ("        spec = describe(desired.get('blueprint', ''), key)",
         "        from campus_gate_jobs import rest_spec, reaches\n"
         "        spec = rest_spec(key, desired) or describe(desired.get('blueprint', ''), key)"),
        ("        if math.hypot(*(max(abs(a-b), abs(a+31-b)) for a,b in zip(anchor,pos))) >= 256:",
         "        if not reaches(key, desired, anchor, pos):"),
    )
    for old, new in replacements:
        if source.count(new) == 1 and old not in source:
            continue
        if source.count(old) != 1 or new in source:
            raise ValueError('Die installierte Baufolge hat eine unbekannte Plan- oder Reichweitenprüfung.')
        source = source.replace(old, new)
    return source


def install(folder):
    import fcntl
    sys.path.insert(0, str(folder))
    from campus_interior import atomic
    rules = folder / 'campus_baufolge.py'
    module = folder / 'campus_gate_jobs.py'
    backup = folder / 'campus_baufolge.py.before-gate-jobs'
    command = ['systemctl', '--user']
    unit = 'atm10-control.service'
    fd = os.open(folder, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if any(p.is_symlink() for p in (rules, module, backup)) or not rules.is_file():
            raise ValueError('Das installierte Baufolgemodul fehlt oder ist verlinkt.')
        before = rules.read_bytes()
        payload = Path(__file__).read_bytes()
        existing = module.read_bytes() if module.exists() else None
        if existing not in (None, payload):
            raise ValueError('Die vorhandene Tor-Erweiterung enthält eine andere Version.')
        updated = update_rules(before.decode()).encode()
        compile(updated, str(rules), 'exec')
        compile(payload, str(module), 'exec')
        subprocess.run(command + ['is-active', '--quiet', unit], check=True)
        if updated == before and existing == payload:
            print('Tor-Erweiterung bereits installiert. Der Controller läuft.')
            return
        mode = rules.stat().st_mode & 0o777
        if updated != before:
            if backup.exists() and backup.read_bytes() != before:
                raise ValueError('Die vorhandene Baufolge-Sicherung weicht ab.')
            if not backup.exists():
                atomic(backup, before, mode)
        try:
            if existing is None:
                atomic(module, payload, 0o644)
            if updated != before:
                atomic(rules, updated, mode)
            subprocess.run(command + ['restart', unit], check=True)
            subprocess.run(command + ['is-active', '--quiet', unit], check=True)
        except BaseException:
            atomic(rules, before, mode)
            if existing is None:
                module.unlink(missing_ok=True)
            subprocess.run(command + ['restart', unit], check=True)
            raise
        print('Tor-Erweiterung aktiv. Der Campus übernimmt die bestehenden Reservierungen von K19 und K37.')
    finally:
        os.close(fd)


if __name__ == '__main__':
    install(Path.home() / 'minecraft/atm10/discord')
