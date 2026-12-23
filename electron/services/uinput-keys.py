#!/usr/bin/env python3
"""Virtual keyboard for controller navigation.

Reads key names or shift+key chords (one per line) from stdin and taps them through /dev/uinput.
Uses only the standard library.
"""
import fcntl
import os
import struct
import sys
import time

KEYS = {
    'up': 103,
    'left': 105,
    'right': 106,
    'down': 108,
    'enter': 28,
    'escape': 1,
    'tab': 15,
    'shift': 42,
    'delete': 14,
    'space': 57,
    **{'code' + str(code): code for code in (*range(2, 14), *range(16, 28), *range(30, 41), *range(43, 54))},
}

EV_SYN, EV_KEY = 0, 1
UI_SET_EVBIT = 0x40045564
UI_SET_KEYBIT = 0x40045565
UI_DEV_CREATE = 0x5501
UI_DEV_DESTROY = 0x5502
BUS_USB = 3


def emit(fd, etype, code, value):
    os.write(fd, struct.pack('llHHi', 0, 0, etype, code, value))


def device(mouse=False):
    fd = os.open('/dev/uinput', os.O_WRONLY | os.O_NONBLOCK)
    fcntl.ioctl(fd, UI_SET_EVBIT, EV_KEY)
    for code in ((272, 273) if mouse else KEYS.values()):
        fcntl.ioctl(fd, UI_SET_KEYBIT, code)
    if mouse:
        fcntl.ioctl(fd, UI_SET_EVBIT, 2)  # EV_REL
        for axis in (0, 1, 8):
            fcntl.ioctl(fd, 0x40045566, axis)  # UI_SET_RELBIT
    name = (b'FinalForm virtual mouse' if mouse else b'FinalForm virtual keyboard').ljust(80, b'\0')
    os.write(fd, struct.pack('80sHHHHi64i64i64i64i', name, BUS_USB, 0x1209, 0x0001, 1, 0,
                             *([0] * 256)))
    fcntl.ioctl(fd, UI_DEV_CREATE)
    return fd


def main():
    keyboard = device()
    mouse = device(True) if '--pointer' in sys.argv else None
    time.sleep(0.5)
    print('ready', flush=True)
    try:
        for line in sys.stdin:
            key = line.strip()
            fd = keyboard
            if mouse is not None and key.startswith('move '):
                values = key.split()[1:]
                if len(values) != 3:
                    continue
                for axis, value in zip((0, 1, 8), values):
                    if int(value):
                        emit(mouse, 2, axis, int(value))
                emit(mouse, EV_SYN, 0, 0)
                continue
            if mouse is not None and key in ('click', 'rightclick'):
                fd = mouse
                codes = [272 if key == 'click' else 273]
            else:
                codes = [KEYS.get(name) for name in key.split('+')]
            if not codes or None in codes:
                continue
            for code in codes:
                emit(fd, EV_KEY, code, 1)
                emit(fd, EV_SYN, 0, 0)
                time.sleep(0.01)
            for code in reversed(codes):
                emit(fd, EV_KEY, code, 0)
                emit(fd, EV_SYN, 0, 0)
    finally:
        for fd in (keyboard, mouse):
            if fd is not None:
                fcntl.ioctl(fd, UI_DEV_DESTROY)
                os.close(fd)


if __name__ == '__main__':
    main()
