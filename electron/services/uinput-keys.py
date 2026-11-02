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
}

EV_SYN, EV_KEY = 0, 1
UI_SET_EVBIT = 0x40045564
UI_SET_KEYBIT = 0x40045565
UI_DEV_CREATE = 0x5501
UI_DEV_DESTROY = 0x5502
BUS_USB = 3


def emit(fd, etype, code, value):
    os.write(fd, struct.pack('llHHi', 0, 0, etype, code, value))


def main():
    fd = os.open('/dev/uinput', os.O_WRONLY | os.O_NONBLOCK)
    fcntl.ioctl(fd, UI_SET_EVBIT, EV_KEY)
    for code in KEYS.values():
        fcntl.ioctl(fd, UI_SET_KEYBIT, code)
    name = b'FinalForm virtual keyboard'.ljust(80, b'\0')
    os.write(fd, struct.pack('80sHHHHi64i64i64i64i', name, BUS_USB, 0x1209, 0x0001, 1, 0,
                             *([0] * 256)))
    fcntl.ioctl(fd, UI_DEV_CREATE)
    time.sleep(0.5)
    print('ready', flush=True)
    try:
        for line in sys.stdin:
            codes = [KEYS.get(name) for name in line.strip().split('+')]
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
        fcntl.ioctl(fd, UI_DEV_DESTROY)
        os.close(fd)


if __name__ == '__main__':
    main()
