# Roadline for Spotify Car Thing

Roadline is a music controller for the original Spotify Car Thing. Its 800 × 480 screen has Now Playing, a playlist browser, a queue, four presets, and Driving Mode. The device app uses BridgeThing for Bluetooth and playback commands. Your iPhone or selected Spotify device plays the audio.

Press the physical Back button on Now Playing to open Library. Turn the dial to browse playlist covers and press to open one. Turn and press again to select a track and play from that playlist. Choose Spotify order, A–Z, or Z–A under **Settings → Playlist order**. The dial scrolls Queue and controls volume on Now Playing. Swipe left on Now Playing for the next track or right to restart or go to the previous track. The moon toggles the black theme.

## Open the Windows simulator

Open [Roadline-Simulator.html](dist/Roadline-Simulator.html) in Chrome or Edge. This file includes the full simulator and runs offline. To regenerate it after changing the source, open a terminal in this folder and run `npm run build:simulator`.

For development with a local server, run `npm run dev` and open [localhost:4180](http://127.0.0.1:4180). Both commands require Node.js 22 or later.

The simulator runs with sample music and needs no npm install. Click the display to tap controls. Use the panel to turn and press the dial, simulate the four preset buttons, or change the connection state. Hold a preset for about a second to save the selected music or named playback context. The scenario menu also tests missing artwork and long titles.

## Test and build

```powershell
npm test
npm install
npm run build
```

The build packages the device app and BridgeThing SDK in `dist/roadline-0.7.0.zip` and writes a SHA-256 checksum beside it. Spotify sign-in happens through the companion app. Roadline needs no Spotify developer credentials or environment file.

## Maps

1. Install Roadline 0.7.0 and open it on the Car Thing. On your iPhone, open BridgeThing and connect to your Car Thing.
2. Create an API key in the [Stadia Maps dashboard](https://client.stadiamaps.com/). The free personal plan covers standard maps, place search, and driving directions. In BridgeThing, open the installed Roadline app's settings. Under **Map setup**, paste the key and tap **Save**. An existing key carries over.
3. When BridgeThing asks for location access on the iPhone, allow it and leave **Precise Location** on. If you previously denied it, go to **Settings → Privacy & Security → Location Services → BridgeThing** on the iPhone.
4. In Roadline's settings on the iPhone, under **Directions**, search for an address or place and tap the matching result. Roadline opens Maps on the Car Thing and displays the route after it gets a precise GPS fix. You can also start a trip from the map button on Now Playing.

Roadline sends destination searches and route coordinates to Stadia Maps and uses the iPhone's internet connection. The default ETA uses standard driving estimates. Tap Back to return to music during a trip. The map icon brings you back to the route, and **End route** stops navigation. In the simulator, search for **Como Park**, then use **Drive forward** or **Miss a turn** in the Maps panel.

## Parking

On the Car Thing, open **Maps → Parking**. Tap the ramp **Level** and **Section** if needed, then tap **Save parking**. Roadline saves the latest accurate GPS position when available. Ramp details can be saved underground without a GPS fix or a Stadia key. The device keeps the last saved spot. To view it on your iPhone, open Roadline's settings in BridgeThing while connected and look under **Saved parking**.

## Queue and dial

Queue opens with the first track selected. Roadline shows artwork when BridgeThing supplies it. Swipe left on a row in the simulator to remove that song. For actual Spotify playback, remove queued songs in Spotify on the iPhone. BridgeThing's player API can read and add to the queue, and exposes no remove command.

The Now Playing dial requests two percentage points per tick when BridgeThing reports an output level and supports setting it. Otherwise the dial sends the existing volume-up and volume-down commands, whose step size is set by the audio output.

## Calls and messages

When Roadline is open, incoming calls show the caller on the left and Accept and Decline on the right. Once connected, the right side shows the duration and End call. BridgeThing supplies the caller name or number. Roadline uses initials when it has a name. Texts and iMessages show a brief banner with the information iOS shares. The BridgeThing companion plays a notification tone if available or says “Message” if speech is available. BridgeThing can lower audio it streams during the alert. Use **Settings → Message banners** to turn off the banners and their sound. In the simulator, use the **Phone** panel to try a message, incoming call, or remote hang-up.

The simulator and device use the same interface. The simulator uses `web/src/mock.js` for sample playback, and the device uses `web/src/bridge.js` for the BridgeThing connection. The input mapping is in `web/src/input.js`.

## Hardware

Start with [Windows setup and hardware testing](docs/HARDWARE.md). See the [platform comparison and compatibility notes](docs/PLATFORM.md) and [changelog](CHANGELOG.md).

Roadline is an independent project. BridgeThing and its SDK are by Joey Eamigh and contributors under the MIT license. [BridgeThing source](https://github.com/JoeyEamigh/bridgething)
