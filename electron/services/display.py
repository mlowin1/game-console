"""Temporary single-output modes. Revert if the launcher exits or doesn't confirm."""
import json
import os
import re
import select
import subprocess
import sys


class Mutter:
    def __init__(self):
        import dbus
        name = 'org.gnome.Mutter.DisplayConfig'
        target = dbus.SessionBus().get_object(name, '/org/gnome/Mutter/DisplayConfig')
        self.service = dbus.Interface(target, name)
        self.allowed = dbus.Interface(target, 'org.freedesktop.DBus.Properties').Get(
            name, 'ApplyMonitorsConfigAllowed')

    def read(self):
        self.serial, monitors, self.layout, props = self.service.GetCurrentState(timeout=4)
        if len(monitors) != 1 or len(self.layout) != 1 or len(self.layout[0][5]) != 1:
            raise ValueError('Multiple displays')
        spec, modes, _ = monitors[0]
        self.spec = tuple(spec)
        scale = self.layout[0][2]
        return dict(name=str(spec[0]), scope='Linux desktop', editable=bool(self.allowed),
                    modes=[dict(id=str(mid), width=int(w), height=int(h), hz=round(float(rate), 3),
                                current=bool(details.get('is-current')))
                           for mid, w, h, rate, default, scales, details in modes
                           if details.get('is-current') or (scale in scales and w >= 1024 and h >= 720)])

    def apply(self, mode):
        x, y, scale, transform, primary, *_ = self.layout[0]
        config = [(x, y, scale, transform, primary, [(self.spec[0], mode, {})])]
        self.service.ApplyMonitorsConfig(self.serial, 0, config, {}, timeout=4)
        self.service.ApplyMonitorsConfig(self.serial, 1, config, {}, timeout=5)


class RandR:
    def read(self):
        text = subprocess.check_output(['xrandr', '--query'], text=True, timeout=4)
        outputs = re.findall(r'^(\S+) connected(?: primary)? \d+x\d+\+', text, re.M)
        if len(outputs) != 1:
            raise ValueError('Multiple displays')
        self.spec = outputs[0]
        modes = []
        for line in text.split(self.spec + ' connected', 1)[1].splitlines()[1:]:
            if line and not line[0].isspace():
                break
            match = re.match(r'^\s+(\d+)x(\d+)\s+(.+)', line)
            if not match:
                continue
            w, h, rates = match.groups()
            for rate in rates.split():
                hz = rate.rstrip('*+')
                if not re.fullmatch(r'\d+(?:\.\d+)?', hz):
                    continue
                if '*' in rate or (int(w) >= 1024 and int(h) >= 720):
                    modes.append(dict(id=w+'x'+h+'@'+hz, width=int(w), height=int(h),
                                      hz=float(hz), current='*' in rate))
        gamescope = os.getenv('FINALFORM_SESSION') == 'gamescope'
        return dict(name=self.spec, scope='Gamescope' if gamescope else 'Console display',
                    editable=gamescope or not os.getenv('WAYLAND_DISPLAY'), modes=modes)

    def apply(self, mode):
        size, rate = mode.split('@')
        subprocess.run(['xrandr', '--output', self.spec, '--mode', size, '--rate', rate],
                       timeout=5, check=True, stdout=subprocess.DEVNULL)


def emit(value):
    print(json.dumps(value), flush=True)


def current(data):
    return next(m['id'] for m in data['modes'] if m['current'])


def preview(api, mode, confirm):
    data = api.read()
    original = current(data)
    spec = api.spec
    if not data['editable'] or mode == original or not any(m['id'] == mode for m in data['modes']):
        raise ValueError('Invalid mode')
    keep = False
    try:
        api.apply(mode)
        updated = api.read()
        if spec != api.spec or current(updated) != mode:
            raise ValueError('Mode not applied')
        keep = confirm(updated)
    finally:
        if not keep:
            latest = api.read()
            if api.spec == spec and current(latest) == mode:
                api.apply(original)
                if current(api.read()) != original:
                    raise RuntimeError('Rollback failed')
    return api.read()


def ask(data):
    emit(dict(data, pending=True))
    return bool(select.select([sys.stdin], [], [], 15)[0]) and sys.stdin.readline() == 'keep\n'


if __name__ == '__main__':
    try:
        session = os.environ.get('FINALFORM_SESSION')
        if session == 'gamescope' or (session == 'weston' and not os.getenv('FINALFORM_PREVIEW_DISPLAY')):
            api = RandR()
        else:
            try:
                api = Mutter()
            except Exception:
                api = RandR()
        if len(sys.argv) == 2:
            emit(preview(api, sys.argv[1], ask))
        else:
            emit(api.read())
    except Exception:
        emit({'error': 'Display control unavailable. Check Linux display settings and use a single active display.'})
