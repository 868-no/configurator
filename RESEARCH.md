# Meshtastic configuration from a webapp: research findings

Researched 2026-11-29. Scope: reading and writing a Meshtastic node's configuration from a browser over **Web Serial** and **Web Bluetooth**. The device HTTP API is out of scope.

## Sources and how far to trust them

Everything below was read from source or official docs. Nothing was run against a real device.

| Source | Revision | Used for |
|---|---|---|
| `meshtastic/firmware` | master `4b93ce0` (2026-11-29), cross-checked against `v2.7.26.54e0d8d` and `v2.8.2.d5f1619` | Admin handling, framing, BLE, serial console |
| `meshtastic/web` | `main` `ab53898` (2026-11-29) | Current transports (Kotlin, compiled to JS) |
| `meshtastic/web` | `v2.7.2` `ee5243a` (2026-08-08), the production client | TypeScript SDK and transports, config save flow |
| `meshtastic/web-flasher` | `c411397` (2026-11-27) | How the flasher talks to a node |
| `meshtastic/protobufs` | master, package 2.8.3 | Message definitions |
| meshtastic.org docs | version 2.8 | Client API, remote admin, Bluetooth config |
| npm registry | queried 2026-11-29 | Package versions and dates |

Items that could not be verified are listed in [Not verified](#not-verified).

## Decision

Build on `@meshtastic/protobufs` with our own serial and Bluetooth transports, ported from the web client's `main` branch.

- `@meshtastic/protobufs` is current: 2.8.3, published 2026-11-29, depends on `@bufbuild/protobuf` ^2.2.3.
- `@meshtastic/core` (2.6.7) and the published transports were last published 2025-09-11. Their source repo `meshtastic/js` was archived 2025-07-10.
- The production web client (v2.7.2) has newer TypeScript transports in its repo, but they are not published.
- The web client's `main` branch has replaced those with a Kotlin Multiplatform SDK, also not published.
- The protocol is small. The two `main` transports are about 280 lines (serial) and 240 lines (Bluetooth) of Kotlin.

Licensing: the protobuf package, the JS libraries, the web client and the flasher are all GPL-3.0. The webapp needs to be GPL-3.0-compatible if distributed.

## How configuration is structured

Configuration is a set of protobuf sections, not one blob.

- **`Config`** (oneof): `device` 1, `position` 2, `power` 3, `network` 4, `display` 5, `lora` 6, `bluetooth` 7, `security` 8, `sessionkey` 9, `device_ui` 10.
- **`ModuleConfig`** (oneof): `mqtt` 1, `serial` 2, `external_notification` 3, `store_forward` 4, `range_test` 5, `telemetry` 6, `canned_message` 7, `audio` 8, `remote_hardware` 9, `neighbor_info` 10, `ambient_lighting` 11, `detection_sensor` 12, `paxcounter` 13, `statusmessage` 14 (since 2.7.20), `traffic_management` 15, `tak` 16, `mesh_beacon` 17 (the last three since 2.8.0).
- **Channels**: 8 slots, each a `Channel` with an index, a role and settings.
- **Owner**: a `User` (long name, short name, and so on).
- Canned messages and ringtone are plain strings with their own admin get/set messages.

### LoRa config

`Config.LoRaConfig` fields: `use_preset` 1, `modem_preset` 2, `bandwidth` 3, `spread_factor` 4, `coding_rate` 5, `frequency_offset` 6, `region` 7, `hop_limit` 8 (max 7), `tx_enabled` 9, `tx_power` 10 (dBm), `channel_num` 11, `override_duty_cycle` 12, `sx126x_rx_boosted_gain` 13, `override_frequency` 14 (MHz), `pa_fan_disabled` 15, `ignore_incoming` 103, `ignore_mqtt` 104, `config_ok_to_mqtt` 105, `fem_lna_mode` 106, `serial_hal_only` 107, `transparent_mode` 108.

`RegionCode` values in the 868 MHz family:

| Name | Value | Note |
|---|---|---|
| `EU_868` | 3 | European Union 868 MHz |
| `UA_868` | 15 | Ukraine, deprecated in 2.8.0 |
| `PH_868` | 20 | Philippines |
| `EU_866` | 29 | EU 866 MHz SRD band |
| `EU_N_868` | 32 | EU 868 MHz with narrow presets |

`UNSET` is 0. Nearby but not 868: `KZ_863` 24, `NZ_865` 11, `NP_865` 25, `EU_874` 30, `EU_917` 31.

`ModemPreset`: `LONG_FAST` 0 (default), `LONG_SLOW` 1 (deprecated), `VERY_LONG_SLOW` 2 (deprecated), `MEDIUM_SLOW` 3, `MEDIUM_FAST` 4, `SHORT_SLOW` 5, `SHORT_FAST` 6, `LONG_MODERATE` 7, `SHORT_TURBO` 8, `LONG_TURBO` 9, `LITE_FAST` 10, `LITE_SLOW` 11, `NARROW_FAST` 12, `NARROW_SLOW` 13, `TINY_FAST` 14, `TINY_SLOW` 15, `MEDIUM_TURBO` 16. The LITE, NARROW and TINY presets are aimed at the EU 866/868 SRD or amateur bands.

### Security and Bluetooth config

`SecurityConfig`: `public_key` 1, `private_key` 2 (sensitive), `admin_key` 3 (repeated, up to three), `is_managed` 4, `serial_enabled` 5, `debug_log_api_enabled` 6, `admin_channel_enabled` 8, `packet_signature_policy` 9 (since 2.8.0).

`BluetoothConfig`: `enabled` 1, `mode` 2 (`RANDOM_PIN` 0, `FIXED_PIN` 1, `NO_PIN` 2), `fixed_pin` 3.

## The protocol

Both transports carry the same two messages: `ToRadio` (client to node) and `FromRadio` (node to client). The encoded `ToRadio` must not exceed 512 bytes.

`ToRadio` variants: `packet` 1 (`MeshPacket`), `want_config_id` 3, `disconnect` 4, `xmodemPacket` 5, `mqttClientProxyMessage` 6, `heartbeat` 7. (Field list from a summary of `mesh.proto`, not read verbatim.)

`FromRadio` variants relevant here: `packet` 2, `my_info` 3, `node_info` 4, `config` 5, `log_record` 6, `config_complete_id` 7, `rebooted` 8, `moduleConfig` 9, `channel` 10, `queueStatus` 11, `metadata` 13, `clientNotification` 16, `deviceuiConfig` 17.

### Reading config

1. Send `ToRadio{want_config_id: <random uint32>}`.
2. The node streams `FromRadio` messages: `my_info`, `metadata`, one `config` per section, one `moduleConfig` per section, `channel` per slot, `node_info` per known node.
3. The node sends `config_complete_id` echoing the nonce. Check that it matches.

The docs warn against relying on the order of step 2.

`MyNodeInfo.my_node_num` gives the node's own number, needed to address admin messages. `DeviceMetadata` gives `firmware_version`, `hw_model`, `hasBluetooth`, `hasWifi`, `hasPKC` and `excluded_modules`.

### Writing config

Each write is an `AdminMessage` inside a `MeshPacket`, inside a `ToRadio{packet}`:

- `decoded.portnum` = `ADMIN_APP`, `decoded.payload` = the encoded `AdminMessage`
- `to` = the node's own number
- `id` = a random packet id
- `want_ack` = true

The v2.7.2 client also sets `from` to its own node number and `want_response` true. The firmware overwrites `from` with 0 for anything a local client sends (`src/mesh/MeshService.cpp:323`).

`AdminMessage` variants for config work:

| Field | Number | Payload |
|---|---|---|
| `get_channel_request` / `_response` | 1 / 2 | index + 1 / `Channel` |
| `get_owner_request` / `_response` | 3 / 4 | bool / `User` |
| `get_config_request` / `_response` | 5 / 6 | `ConfigType` / `Config` |
| `get_module_config_request` / `_response` | 7 / 8 | `ModuleConfigType` / `ModuleConfig` |
| `get_canned_message_module_messages_request` / `_response` | 10 / 11 | bool / string |
| `get_device_metadata_request` / `_response` | 12 / 13 | bool / `DeviceMetadata` |
| `get_ringtone_request` / `_response` | 14 / 15 | bool / string |
| `set_owner` | 32 | `User` |
| `set_channel` | 33 | `Channel` |
| `set_config` | 34 | `Config` (one section) |
| `set_module_config` | 35 | `ModuleConfig` (one section) |
| `set_canned_message_module_messages` | 36 | string |
| `set_ringtone_message` | 37 | string |
| `set_fixed_position` / `remove_fixed_position` | 41 / 42 | `Position` / bool |
| `begin_edit_settings` | 64 | bool |
| `commit_edit_settings` | 65 | bool |
| `factory_reset_device` | 94 | int32, also clears BLE bonds |
| `reboot_seconds` | 97 | int32, negative cancels |
| `shutdown_seconds` | 98 | int32 |
| `factory_reset_config` | 99 | int32, keeps BLE bonds |
| `nodedb_reset` | 100 | bool |
| `session_passkey` | 101 | bytes, not part of the oneof |

`ModuleConfigType` enum values are one lower than the `ModuleConfig` oneof field numbers (`MQTT_CONFIG` is 0, `mqtt` is field 1).

### Transactions and reboots

The official client's save sequence (v2.7.2, `packages/sdk/src/features/config/domain/ConfigEditor.ts`):

1. `begin_edit_settings`
2. `set_config` for each changed section
3. `set_module_config` for each changed section
4. `set_channel` for each changed channel
5. `set_owner` if changed
6. any other queued admin messages
7. `commit_edit_settings`

`main` batches the same set (`packages/sdk-kmp/.../Admin.kt`): config, module config, owner, channel, favourite and ignored-node writes go inside the transaction; anything else is sent on its own first. In the external Kotlin SDK, writes inside a transaction go with `want_ack` false and only begin and commit are acked.

Firmware behaviour (`src/modules/AdminModule.cpp`):

- `commit_edit_settings` always saves and reboots after 7 seconds. It disables Bluetooth first, so a BLE link drops before any reply arrives.
- Inside a transaction, individual sets defer both the save and the reboot.
- On master, an abandoned transaction auto-commits after 60 seconds idle, without a reboot.
- Outside a transaction, the firmware decides per section whether a reboot is needed. `set_channel` alone never reboots.
- LoRa changes sent outside a transaction: v2.7.26 reboots if any radio parameter changed; from v2.8 they apply live.

After a commit, treat a dropped link as success, wait for the node to come back, and re-run the config read to confirm.

### Authorisation

- **Local admin needs no session passkey.** The firmware only checks it when `mp.from != 0` (`AdminModule.cpp:242`), and the v2.7.2 web client never references `session_passkey`.
- **Managed mode blocks local admin.** If `security.is_managed` is set, standard firmware silently ignores every local admin message (`AdminModule.cpp:186`). The tool can read such a node but not write to it, and gets no error. Check `is_managed` after the config read and tell the user.
- **Remote admin** (other nodes over the mesh) is a separate feature, not planned here. On firmware 2.5+ the controller's public key must be in the target's `admin_key` list, and set messages must carry a `session_passkey` from a previous get response, valid for 300 seconds.

## Web Serial

Reference implementation: `meshtastic/web` `main`, `packages/sdk-kmp/src/jsMain/kotlin/org/meshtastic/sdk/js/WebSerialTransport.kt` and `Framing.kt`.

### Framing

```
0x94 0xC3 <length high byte> <length low byte> <protobuf>
```

- Same framing in both directions.
- Lengths over 512 are treated as corruption; resync by scanning for `0x94` again.
- No CRC.

Use a byte-at-a-time state machine (`FrameAssembler` in `Framing.kt`): scan for `0x94`, expect `0xC3`, read two length bytes, read the payload, and fall back to scanning on anything unexpected. The v2.7.2 buffer-scan version is weaker.

### Opening the port

1. `navigator.serial.requestPort()` with no filters, inside a user gesture.
2. If the port already has `readable` or `writable` set, `close()` it and wait 200 ms.
3. `open({baudRate: 115200, bufferSize: 65536})`. On a busy error (`InvalidStateError`, or a message matching "already open", "failed to open serial port" or "access is denied"), retry after 250, 500 and 750 ms.
4. `setSignals({dataTerminalReady: true, requestToSend: true})`, ignoring failure. Only `main` does this.
5. Discard input until the line is quiet for 50 ms, 300 ms at most.
6. Start the read loop, then send `want_config_id`.

### Behaviour to handle

- **Log text in the stream.** The port is a plain-text debug console until the first valid `ToRadio` frame arrives. Afterwards, logs become `LogRecord` protobufs only if `security.debug_log_api_enabled` is set; otherwise raw text keeps arriving between frames. The framer must discard everything outside a frame.
- **Heartbeat.** The firmware drops a serial client after 15 minutes without contact (`src/SerialConsole.cpp:42`). Send `ToRadio{heartbeat: {}}` periodically. The v2.7.2 client sends one every 5 seconds during the config read and every 5 minutes afterwards.
- **Reboot.** Native-USB boards disappear and re-enumerate. Remember the USB vendor and product ID from `port.getInfo()` and re-find the port through `navigator.serial.getPorts()`. `main` only reconnects when exactly one permitted port matches. The firmware sends `FromRadio{rebooted}` on boot.
- **Exclusive access.** Only one program can hold the port.
- **`security.serial_enabled = false`** disables the serial API. A serial-only tool cannot recover that.
- **Serial module.** `moduleConfig.serial.override_console_serial_port` re-initialises the console UART at the module's baud rate, which can break the connection.

### Browser support

- Chrome, Edge and Opera desktop 89+.
- Chrome for Android 148+ (May 2026).
- Firefox desktop 151+ (May 2026), behind a one-time prompt.
- Not Safari, not iOS, not Firefox for Android.

### What the web flasher does

The flasher uses `@meshtastic/core` 2.6.4 and `@meshtastic/transport-web-serial` 0.2.1 from JSR (`stores/deviceStore.ts`):

- `requestPort()` with no filters, `TransportWebSerial.createFromPort(port, 115200)`, `new MeshDevice(transport, randomId)`, `configure()`.
- It races `configure()` against a 5-second timeout with the comment "this may hang even though config is received". The old library's configure promise is not dependable.
- It uses the connection to send `enterDfuMode()`. It never writes config.
- For ESP32 it also offers a "1200 baud" reset: open the port at 1200 baud, wait 500 ms, close.
- On cleanup it calls `port.forget()`.

## Web Bluetooth

Reference implementation: `meshtastic/web` `main`, `packages/sdk-kmp/src/jsMain/kotlin/org/meshtastic/sdk/js/WebBluetoothTransport.kt`.

### GATT layout

| Role | UUID | Use |
|---|---|---|
| Service | `6ba1b218-15a8-461f-9fa8-5dcae273eafd` | `requestDevice` filter |
| ToRadio | `f75c76d2-129e-4dad-a1dd-7866124401e7` | write |
| FromRadio | `2c55e69e-4993-11ed-b878-0242ac120002` | read |
| FromNum | `ed9da18c-a800-4f66-a670-aa7547e34453` | notify, read |
| LogRadio | `5a3d6e49-06e6-4423-9944-e9de8cdf9547` | notify, `LogRecord` protobufs (optional) |

Source: firmware `src/BluetoothCommon.h`; the same constants appear in both web client versions.

### Connecting

1. `navigator.bluetooth.requestDevice({filters: [{services: [SERVICE]}]})`, inside a user gesture.
2. `device.gatt.connect()`. On a transient failure (`NetworkError`, or a message matching "connection attempt failed" or "gatt"), retry once after 750 ms.
3. `getPrimaryService`, then get the ToRadio, FromRadio and FromNum characteristics.
4. Listen for `gattserverdisconnected` on the device.
5. `startNotifications()` on FromNum and listen for `characteristicvaluechanged`.
6. Drain FromRadio once, then send `want_config_id`.

### Reading and writing

- **Write:** bare protobuf to ToRadio, no stream header. Use `writeValueWithResponse` (fall back to `writeValue`).
- **Read:** `readValue()` on FromRadio repeatedly until it returns zero bytes. Each read returns one bare `FromRadio`.
- Drain on every FromNum notification and after every write.
- **Serialise all GATT operations with a mutex.** Chrome rejects overlapping operations on one device. v2.7.2 only guards reads; `main` guards reads and writes.
- Neither client version sets an MTU. The docs recommend 512; ESP32 firmware requests 517 itself.

### Behaviour to handle

- **One central at a time.** If a phone app is connected, the browser cannot connect. The official client's error text tells users to disconnect the phone first.
- **Pairing.** Web Bluetooth has no pairing API; the OS dialog appears when a protected characteristic is first touched.
  - Default mode is `RANDOM_PIN` on devices with a screen (a 6-digit PIN shown per pairing) and `FIXED_PIN` with `123456` on devices without one.
  - In both PIN modes the characteristics require an encrypted, authenticated link.
  - `NO_PIN` leaves the link unencrypted and open.
- **ESP32:** Bluetooth is disabled when WiFi is enabled.
- **Reboot.** The link drops on commit. Reconnect through `navigator.bluetooth.getDevices()` by device ID when the browser has it; otherwise the user must re-select the device.

### Browser support

- Chrome 56+, Edge 79+, Opera, Chrome for Android, Samsung Internet.
- Not Firefox, not Safari, not any iOS browser.
- `getDevices()` is listed as flag-gated.

## Import and export formats

- **`DeviceProfile`** (`meshtastic/clientonly.proto`), a binary protobuf conventionally saved as `.cfg`. This is the cross-client format.
  - Fields: `long_name` 1, `short_name` 2, `channel_url` 3, `config` 4 (`LocalConfig`), `module_config` 5 (`LocalModuleConfig`), `fixed_position` 6, `ringtone` 7, `canned_messages` 8, `is_unmessagable` 9, `is_licensed` 10. All optional.
  - Supported by Android, Apple, the Python CLI (`--export-config --export-format binary`) and the web client's `main` branch. Not in web v2.7.2.
  - `config.security` can carry the private key. The web client excludes it by default, never applies `is_licensed` on import, and skips `traffic_management` on import.
- **Python CLI YAML** (`--export-config`), the CLI's own format. Top-level keys: `owner`, `owner_short`, `channel_url`, `canned_messages`, `ringtone`, `location`, `config`, `module_config`. Key bytes are prefixed `base64:`. The CLI converts it to a `DeviceProfile` internally.
- **Channel URL:** `https://meshtastic.org/e/#<payload>`, where the payload is an `AppOnly.ChannelSet` (channel settings plus optional LoRa config), base64url without padding. `?add=true` before the fragment means add the channels rather than replace them, and omits LoRa config.

## Implementation checklist

- Depend on `@meshtastic/protobufs` and `@bufbuild/protobuf` v2; create messages with `create(Schema, {...})` and encode with `toBinary`.
- One transport interface with two implementations, each delivering whole `FromRadio` payloads and accepting whole `ToRadio` payloads.
- Serial: state-machine framer, open with retry, DTR/RTS, stale-input drain, heartbeat, reconnect by USB IDs.
- Bluetooth: GATT mutex, drain on notify and after write, connect retry, reconnect through `getDevices()`.
- Config read with a nonce check and a timeout that does not depend on a single promise.
- Config write as a begin/commit transaction; treat link loss after commit as success, then reconnect and re-read to confirm.
- Detect `security.is_managed` and explain that writes are blocked.
- Feature-detect `navigator.serial` and `navigator.bluetooth` and say which browsers work.

## Found on real hardware

ThinkNode M9, firmware 2.8.2, USB serial (CH340), 2026-11-30. Each point was then confirmed in the firmware source.

- A config read takes about 0.3 s. Each admin message is confirmed in 30 to 70 ms; the node is readable again about 13 s after `commit_edit_settings`.
- `lora.tx_power` 0 comes back as the region's limit (27 in the 868 MHz regions): `RadioInterface.cpp` writes the resolved power back into the config.
- Telemetry intervals are raised at start to a minimum that depends on the role: 12 hours for Router and Router Late, 30 minutes otherwise. The minimum is set upstream.
- A change of role runs `installRoleDefaults`: for Router it resets the position and module intervals, sets the rebroadcast mode to core port numbers only and marks the owner as not taking direct messages. Sections sent after the device section win, which is the order the plan uses. Nothing clears the owner flag when the role changes again.
- `factory_reset_config` removes the saved settings, channels, owner record and node database and installs defaults, keeping the private key when Bluetooth bonds are not erased, then restarts the node. `factory_reset_device` also erases the bonds and the key. On the M9 the config reset was confirmed in about 0.6 s and the node was readable again 11 s later, with the same node number and keypair, the default name ("Meshtastic 2a09"), no region and no position. Nodes with a touchscreen (T-Deck, ThinkNode M9 with TFT and others) default to Bluetooth off (`installDefaultConfig`), so after a reset they cannot be reached over Bluetooth until it is turned on at the screen.
- Opening the port with DTR and RTS asserted did not restart the node (its reboot count only went up after a commit or a reset).
- The node number is derived from the public key (`NodeDB::createNewIdentity`, crc32 of the key), so a node with a new keypair has a new number. A `set_config` for the security section that carries both keys takes them as they are; the number follows at the next start. `MyNodeInfo.device_id` (16 bytes on the M9) does not change.
- A node with no region has no keypair. The `set_config` that gives it its first region makes one and moves the node number at once; on the M9 that message was answered with `NO_RESPONSE`, and the node then sent a new `my_info` (firmware 2.8.1 and later). Messages to the old number are not acted on.
- Every admin message takes effect in memory as it arrives, inside a transaction too; only the save and the restart wait for the commit. A transaction left idle for 60 seconds is committed, without a restart, by the next admin message (`expireStaleEditTransaction`).
- MQTT that is enabled and not proxied through a client is refused with `BAD_REQUEST` on hardware built without networking (`MQTT::isValidConfig`).
- `set_fixed_position` stores the coordinates, turns `fixed_position` on and sends the position at once. It works inside an edit transaction.
- A position finer than 15 bits is lowered to 15 on a channel with a public key (`PositionPrecision.h`), when the channel is set and when a position is sent. The map report accepts 12 to 15 bits and uses 14 for anything else (`MQTT.cpp`).

## Not verified

- PIN pairing through Web Bluetooth on Linux and Windows, and whether Chrome on Linux still needs a flag. The Web Bluetooth status page marks on-demand pairing as supported only on Android and macOS.
- Whether nRF52 boards need DTR asserted, and whether toggling DTR/RTS resets classic ESP32 boards. (An ESP32-S3 behind a CH340 was not reset by opening the port from Linux; see above.)
- How the `main` client's engine paces heartbeats and handles reconnection; that code is in the external Kotlin `meshtastic-sdk`, which was only partly read.
- The verbatim comments on `ToRadio` and `DeviceMetadata` in `mesh.proto`; those field lists come from a summary.
- Reconnect-after-reboot logic in the v2.7.2 web client.

## References

- [Client API](https://meshtastic.org/docs/development/device/client-api/)
- [Remote Node Administration](https://meshtastic.org/docs/configuration/remote-admin/)
- [Bluetooth config](https://meshtastic.org/docs/configuration/radio/bluetooth/)
- [meshtastic/protobufs](https://github.com/meshtastic/protobufs): `admin.proto`, `config.proto`, `module_config.proto`, `mesh.proto`, `clientonly.proto`
- [meshtastic/firmware](https://github.com/meshtastic/firmware): `src/modules/AdminModule.cpp`, `src/mesh/MeshService.cpp`, `src/mesh/StreamAPI.cpp`, `src/SerialConsole.cpp`, `src/BluetoothCommon.h`, `src/nimble/NimbleBluetooth.cpp`
- [meshtastic/web](https://github.com/meshtastic/web): `packages/sdk-kmp/src/jsMain/kotlin/org/meshtastic/sdk/js/` on `main`; `packages/transport-web-serial`, `packages/transport-web-bluetooth` and `packages/sdk` at `v2.7.2`
- [meshtastic/web-flasher](https://github.com/meshtastic/web-flasher): `stores/deviceStore.ts`
- [Web Bluetooth implementation status](https://github.com/WebBluetoothCG/web-bluetooth/blob/main/implementation-status.md)
- [Chrome 148 release notes](https://developer.chrome.com/release-notes/148) (Web Serial on Android)
- [Web Serial in Firefox](https://hacks.mozilla.org/2026/05/web-serial-support-in-firefox/)
