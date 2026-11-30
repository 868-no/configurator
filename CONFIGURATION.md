# Configuration

This document describes the configuration changes the tool will make. Some are always applied, while others are based on user input.


## Always apply

Region EU_N_868 and preset Narrow Fast, with the frequency slot left to the region (slot 1, 869.442 MHz) and no frequency override.

Enable "Ok to MQTT".

Disable "Ignore MQTT".

Transmit power and duty cycle override at their defaults: power 0 (the most the region allows), override off.

Time zone: Norway (CET-1CEST,M3.5.0,M10.5.0/3).

Never changed, but pointed out to the user when found:
    Transmit disabled: left as it is.
    Bluetooth with a fixed PIN: warn that anyone who knows it can change the node.
    Firmware 2.7: tell the user to update if they can.

Channel list should look like this:
    Primary channel, empty name field, default encryption key.
    Secondary channel, named "Nord-Norge", default encryption key.
    Secondary channel, named "Trøndelag", default encryption key.
    Secondary channel, named "Vestlandet", default encryption key.
    Secondary channel, named "Østlandet", defualt encryption key.
    Secondary channel, named "Sørlandet", default encryption key.

## Factory reset

Offer a toggle, disabled by default, to reset the node to factory settings before writing.

Keep the node's short and long names and its keypair, and write them back. Its position too, if it is set up as a fixed node.

The reset restarts the node, so the settings are written when the node is connected again.

Warn that a node with a touchscreen comes back with Bluetooth switched off.

## Special note about firmware 2.7.

If the node is running firmware 2.7, then region EU_N_868 and preset Narrow Fast will not be available. Its settings must be manually replicated instead, in region EU_868.

LoRa settings:
    Use Preset: False
    Bandwidth: 62
    Spread Factor: 7
    Coding Rate: 6
    Frequency Override: 869.44165 MHz

Primary channel must be explicitly named "NarrowFast".


## Question: Does the node move?

### Yes

Enable GPS and smart position, with a minimum interval of 15 minutes. Disable fixed location.

Set nodeinfo broadcast interval to 6 hours, and position broadcast interval to 3 hours.

### No

Enable fixed location.

Disable GPS and smart position.

Set nodeinfo a position broadcast intervals to 12 hours.

Prompt for the coordinates of where it is mounted, and set them as its fixed position. Leaving them empty keeps the position the node has. The fields are shown with the question about sharing the position.


## Question: Where is the node located?

### On me

Only avaiable when "Does it move: Yes".

Set role to CLIENT.

Set hop limit to 3.

Rebroadcast mode: all.

Mark the node as messagable (clear "unmessagable").

### In or on a building, or other structure

Only avaiable when "Does it move: No".

Set role to CLIENT_BASE.

Set hop limit to 3.

Rebroadcast mode: all.

Mark the node as unmessagable.

Note that the user should add their personal node as a favorite on this node afterwards.

### On a vehicle

Only avaiable when "Does it move: Yes".

Set role to CLIENT_BASE.

Set hop limit to 3.

Rebroadcast mode: all.

Mark the node as unmessagable.

Note that the user should add their personal node as a favorite on this node afterwards.

### On a mountain top

Only avaiable when "Does it move: No".

Set role to ROUTER.

Set hop limit to 1.

Rebroadcast mode: core port numbers only (the firmware sets this itself for a router).

Mark the node as unmessagable.

Enable voltage reporting whatever the answer about power, with a 12 hour interval (the shortest the firmware allows a router; a solar powered router gets this too).

Note that the user should consider favoriting neighboring routers on this node, in order to take advantage of zero-cost hops.


## Do you want to share your node's approximate position with other users?

### Yes

Provide a slider with steps that match Meshtastic's own values. Only the four steps the firmware keeps on a channel with the default key and in a map report are offered: 5.8 km, 2.9 km, 1.5 km and 700 m. The slider starts at 1.5 km.

Enable position sharing on the primary channel, and set the selected precision there.

Disable position sharing on the secondary channels.

### No

Explain that sharing makes it easier to find users in your area, and helps with network diagnostics - but that we understand some users have privacy concerns about it.

Disable position sharing on every channel.


## Question: How is the node powered?

### Battery, manually charged.

Disable all telemetry.

### Solar panel

Enable voltage reporting, 3 hour interval.

Disable all other telemetry.

### Constant supply

Disable all telemetry.


## Question: Does the node have Internet access?

Only show this question if the node is in a fixed position.
If it is NOT in a fixed position, treat this question as answered "No".

Only show this question if the node's hardware has Wi-Fi or Ethernet.
If it has neither, treat this question as answered "No", and tell the user so.

### Yes

Enable uplink on the default channel. Disable downlink on it.
Enable uplink and downlink on all secondary channels.

Ask the user for their region:
    Nord-Norge
    Trøndelag
    Vestlandet
    Østlandet
    Sørlandet

Enable the MQTT module:
    Server: mqtt.868.no
    Username: meshdev
    Password: large4cats
    Root topic: msh/EU_868/NO/<region>
    TLS: false
    Encryption: true
    Client proxy: false

Note to the user that the node needs its own Internet connection (Wi-Fi or Ethernet), set up in the Meshtastic app, unless one is already set up on it. The tool does not set it up.

If the user has chosen to enable position sharing:
    Map reporting: true
    Consent: true
    Position accuracy: Match primary channel position accuracy.
    Interval: 1 hour

If the user has chosen not to share its position:
    Map reporting: false

### No

Disable the MQTT module.

Disable all uplinks and downlinks.

Disable map reporting.
