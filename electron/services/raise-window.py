"""Raise only the requested app. Fall back to its launcher when unavailable."""
import sys
import time
import gi
gi.require_version('Wnck', '3.0')
from gi.repository import Wnck, Gdk, GdkX11, GLib

app = sys.argv[1]
pid = int(sys.argv[2]) if len(sys.argv) > 2 else 0

def matches(window):
    if window.get_window_type() not in (Wnck.WindowType.NORMAL, Wnck.WindowType.DIALOG):
        return False
    name = (window.get_class_group_name() or '').lower()
    if pid:
        return window.get_pid() == pid or name == 'finalform-' + app
    if app == 'steam':
        return name == 'steam' and window.get_name() == 'Steam'
    if app == 'ea':
        return name in ('steam_proton', 'eadesktop.exe', 'ea') and window.get_name() in ('EA', 'EA app')
    if app == 'jellyfin':
        return 'jellyfin' in name
    return app in ('spotify', 'discord') and name == app

def raise_window():
    screen = Wnck.Screen.get_default()
    if not screen:
        return False
    screen.force_update()
    for window in reversed(screen.get_windows_stacked()):
        if not matches(window):
            continue
        stamp = GdkX11.x11_get_server_time(Gdk.get_default_root_window())
        if window.is_minimized():
            window.unminimize(stamp)
        window.activate(stamp)
        for _ in range(12):
            time.sleep(.04)
            while GLib.MainContext.default().iteration(False):
                pass
            if window.is_active():
                return True
    return False

sys.exit(0 if raise_window() else 1)
