"""One bounded wireless request. Input (including any PSK) arrives only on stdin."""
import json
import os
import pwd
import sys
import time
import dbus

NM = 'org.freedesktop.NetworkManager'
ROOT = '/org/freedesktop/NetworkManager'
WIFI = NM + '.Device.Wireless'
BT = 'org.bluez'
ADAPTER = BT + '.Adapter1'
DEVICE = BT + '.Device1'
PROPS = 'org.freedesktop.DBus.Properties'
SSID = '802-11-wireless'
SEC = SSID + '-security'


def obj(path, service=NM):
    return bus.get_object(service, path, introspect=False)


def props(path, iface):
    return dbus.Interface(obj(path), PROPS).GetAll(iface)


def radio(path, iface, key, value, service=NM):
    dbus.Interface(obj(path, service), PROPS).Set(iface, key, dbus.Boolean(value))


def wait_for(check, seconds):
    for _ in range(seconds * 4):
        if check():
            return
        time.sleep(.25)
    raise TimeoutError()


def label(raw):
    return bytes(raw).decode('utf-8', errors='replace')


def security(ap):
    flags = int(ap['WpaFlags'] | ap['RsnFlags'])
    if flags & 0x100:
        return 'WPA'
    if flags & 0x400:
        return 'WPA3'
    return 'Other' if flags or ap['Flags'] & 1 else 'Open'


def wifi(action, target, password):
    if not bus.name_has_owner(NM):
        return dict(error='NetworkManager is unavailable.')
    manager = dbus.Interface(obj(ROOT), NM)
    devices = [p for p in manager.GetDevices() if props(p, NM + '.Device')['DeviceType'] == 2]
    if not devices:
        return dict(error='No Wi-Fi adapter detected. Connect an adapter and refresh.')
    dev = devices[0]
    if action in ('on', 'off'):
        radio(ROOT, NM, 'WirelessEnabled', action == 'on')
        wait_for(lambda: bool(props(ROOT, NM)['WirelessEnabled']) == (action == 'on'), 4)
    state = props(ROOT, NM)
    if not state['WirelessHardwareEnabled']:
        return dict(error='Wi-Fi is blocked by a hardware switch.')
    enabled = bool(state['WirelessEnabled'])
    if action == 'scan' and enabled:
        before = props(dev, WIFI)['LastScan']
        dbus.Interface(obj(dev), WIFI).RequestScan(dbus.Dictionary({}, signature='sv'))
        wait_for(lambda: props(dev, WIFI)['LastScan'] != before, 12)

    # Resolve only profiles and access points currently reported by NetworkManager.
    profiles = {}
    settings = dbus.Interface(obj(ROOT + '/Settings'), NM + '.Settings')
    for path in settings.ListConnections():
        profile = dbus.Interface(obj(path), NM + '.Settings.Connection')
        try:
            data = profile.GetSettings()
        except dbus.DBusException:
            continue
        if SSID not in data or 'ssid' not in data[SSID]:
            continue
        raw = bytes(data[SSID]['ssid'])
        key = data.get(SEC, {}).get('key-mgmt', '')
        kind = {'': 'Open', 'wpa-psk': 'WPA', 'sae': 'WPA3'}.get(key, 'Other')
        profiles[str(path)] = (raw, kind, profile)
    if action == 'forget':
        profiles[target][2].Delete()
        return wifi('read', '', '')
    if action == 'disconnect':
        if target != str(dev):
            raise ValueError()
        dbus.Interface(obj(dev), NM + '.Device').Disconnect()
        return wifi('read', '', '')

    networks = {}
    device = props(dev, WIFI)
    if enabled:
        for path in device['AccessPoints']:
            try:
                ap = props(path, NM + '.AccessPoint')
            except dbus.DBusException:
                continue
            raw = bytes(ap['Ssid'])
            if not raw:
                continue
            kind = security(ap)
            active = path == device['ActiveAccessPoint']
            old = networks.get((raw, kind))
            if old and not active and (old['connected'] or old['signal'] >= ap['Strength']):
                continue
            networks[raw, kind] = dict(id=str(path) + '|' + raw.hex() + '|' + kind,
                name=label(raw), security=kind, signal=int(ap['Strength']), connected=active,
                saved=any(p[:2] == (raw, kind) for p in profiles.values()))
    if action == 'connect':
        row = next(r for r in networks.values() if r['id'] == target)
        path, encoded, kind = target.split('|')
        raw = bytes.fromhex(encoded)
        saved = next((p for p, v in profiles.items() if v[:2] == (raw, kind)), None)
        if saved:
            active = manager.ActivateConnection(dbus.ObjectPath(saved), dev, dbus.ObjectPath(path))
        else:
            if kind == 'Other':
                return dict(error='Set up this network in Linux first.')
            user = pwd.getpwuid(os.getuid()).pw_name
            config = {'connection': {'type': SSID, 'id': row['name'],
                      'permissions': dbus.Array(['user:' + user + ':'], signature='s')},
                      SSID: {'ssid': dbus.ByteArray(raw)}}
            if kind != 'Open':
                if not password:
                    return dict(error='Enter the Wi-Fi password.')
                config[SEC] = {'key-mgmt': 'sae' if kind == 'WPA3' else 'wpa-psk', 'psk': password}
            _, active = manager.AddAndActivateConnection(
                dbus.Dictionary(config, signature='sa{sv}'), dev, dbus.ObjectPath(path))
        def connected():
            status = props(active, NM + '.Connection.Active')['State']
            if status in (3, 4):
                raise ValueError()
            return status == 2
        wait_for(connected, 25)
        return wifi('read', '', '')
    return dict(enabled=enabled, device=str(dev),
                items=sorted(networks.values(), key=lambda r: (r['connected'], r['signal']), reverse=True),
                profiles=[dict(id=p, name=label(v[0])) for p, v in profiles.items()])


def bluetooth(action, target):
    if not bus.name_has_owner(BT):
        return dict(error='Bluetooth service unavailable. Check the adapter and BlueZ.')
    objects = dbus.Interface(obj('/', BT), 'org.freedesktop.DBus.ObjectManager').GetManagedObjects()
    adapter = next((p for p, data in objects.items() if ADAPTER in data), None)
    if not adapter:
        return dict(error='No Bluetooth adapter detected. Connect an adapter and refresh.')
    control = dbus.Interface(obj(adapter, BT), ADAPTER)
    powered = bool(objects[adapter][ADAPTER]['Powered'])
    if action in ('on', 'off'):
        radio(adapter, ADAPTER, 'Powered', action == 'on', BT)
    elif action == 'scan':
        control.StartDiscovery()
        try:
            time.sleep(8)
        finally:
            control.StopDiscovery()
    elif action == 'read':
        rows = []
        for path, data in objects.items():
            info = data.get(DEVICE, {})
            if info.get('Adapter') != adapter:
                continue
            rows.append(dict(id=str(path), name=str(info.get('Alias') or info['Address']),
                             address=str(info['Address']), paired=bool(info['Paired']),
                             connected=bool(info['Connected'])))
        return dict(enabled=powered, items=sorted(rows, key=lambda r:
                    (not r['connected'], not r['paired'], r['name'].lower())))
    else:
        info = objects[target][DEVICE]
        if info['Adapter'] != adapter:
            raise ValueError()
        device = dbus.Interface(obj(target, BT), DEVICE)
        if action == 'forget' and info['Paired']:
            control.RemoveDevice(dbus.ObjectPath(target))
        elif action == 'disconnect' and info['Connected']:
            device.Disconnect()
        elif action == 'connect' and info['Paired']:
            device.Connect(timeout=25)
        elif action == 'pair' and not info['Paired']:
            pair(target, device)
            if not dbus.Interface(obj(target, BT), PROPS).Get(DEVICE, 'Connected'):
                device.Connect(timeout=20)
        else:
            raise ValueError()
    return bluetooth('read', '')


def pair(target, device):
    # A process-local agent for Just Works devices only. Never confirm a PIN.
    import dbus.service
    from gi.repository import GLib
    agent_path = '/org/finalform/Pairing'
    class Agent(dbus.service.Object):
        @dbus.service.method(BT + '.Agent1', in_signature='o', out_signature='')
        def RequestAuthorization(self, path):
            if path != target:
                raise dbus.DBusException('Unexpected device', name=BT + '.Error.Rejected')

        @dbus.service.method(BT + '.Agent1', in_signature='', out_signature='')
        def Cancel(self):
            pass

        @dbus.service.method(BT + '.Agent1', in_signature='', out_signature='')
        def Release(self):
            pass

    agent = Agent(bus, agent_path)
    manager = dbus.Interface(obj('/org/bluez', BT), BT + '.AgentManager1')
    manager.RegisterAgent(agent_path, 'NoInputNoOutput')
    loop = GLib.MainLoop()
    errors = []
    def failed(error):
        errors.append(error)
        loop.quit()
    try:
        device.Pair(reply_handler=loop.quit, error_handler=failed, timeout=35)
        loop.run()
        if errors:
            raise errors[0]
    finally:
        manager.UnregisterAgent(agent_path)
        agent.remove_from_connection()


if __name__ == '__main__':
    from dbus.mainloop.glib import DBusGMainLoop
    DBusGMainLoop(set_as_default=True)
    request = json.load(sys.stdin)
    action = request['action']
    target = request.get('id', '')
    try:
        bus = dbus.SystemBus()
        result = wifi(action, target, request.get('password', '')) if request['kind'] == 'wifi' else bluetooth(action, target)
    except Exception:
        result = dict(error={'pair': 'Pairing or connection failed. Refresh and check pairing mode. PIN devices may require Linux settings.',
                             'connect': 'Connection failed. Check credentials or device range and refresh.',
                             'scan': 'Scan failed. Check the radio and try again.'}.get(action,
                             'Could not complete the request. Refresh and check system permissions.'))
    print(json.dumps(result))
