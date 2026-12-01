# Roadline for Spotify Car Thing

Roadline is a music controller for the original Spotify Car Thing. Its 800 × 480 screen has Now Playing, a playlist browser, a queue, four presets, and Driving Mode. The device app uses BridgeThing for Bluetooth and playback commands. Your iPhone or selected Spotify device plays the audio.

Press the physical Back button on Now Playing to open Library. Turn the dial to browse playlist covers and press to open one. Turn and press again to select a track and play from that playlist. Press Back inside a playlist to return to the playlist covers. Choose Spotify order, A–Z, or Z–A under **Settings → Playlist order**. The dial scrolls Queue and controls volume on Now Playing. Swipe left on Now Playing for the next track or right to restart or go to the previous track. The moon toggles the black theme.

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

The build packages the device app and BridgeThing SDK in `dist/roadline-0.9.1.zip` and writes a SHA-256 checksum beside it. Spotify sign-in happens through the companion app. Roadline needs no Spotify developer credentials or environment file.

## Voice control

Set up the voice model in the BridgeThing iPhone app and leave the Car Thing microphone unmuted. With Roadline open, say **“Hey BridgeThing”** and a command. The voice panel shows listening, what BridgeThing heard, and the result. For push-to-talk, use **Roadline Settings → Voice control**, or assign **Voice control** under **Settings → Presets**. Press to start and press again when you finish speaking.

| Action | Example phrases |
| --- | --- |
| Playback | “Pause”, “Resume”, “Next track”, “Previous track”, “Restart this song” |
| Volume and shuffle | “Volume up”, “Volume down”, “Turn shuffle on”, “Turn shuffle off” |
| Named music | “Play playlist Night Drive”, “Play song Soft Focus by Northline” |
| Navigation and shortcuts | “Show queue”, “Open library”, “Roadline shortcut two” |
| Parking | “Save parking”, “Open parking” |

Use **“Roadline shortcut”** for your Roadline presets. BridgeThing can handle **“play preset”** as one of its own presets. Named music depends on the Spotify results BridgeThing can return. Parking saves the current iPhone location, or the selected ramp details when the Parking screen is open. Try the same phrases in the simulator’s **Voice command** field to test Roadline without a microphone.

Press the dial while the voice panel says **Listening** to finish capture without waiting for BridgeThing’s end-of-speech detection. BridgeThing still processes the speech on your iPhone.

## Parking

On the Car Thing, tap physical **Preset 4** and press the dial to activate **Save Parking**. Select the ramp **Level** and **Section** first if needed. Roadline closes Parking after saving. If you assigned Preset 4 to something else, you can choose **Parking** under **Settings → Presets**. Roadline asks the connected iPhone for a recent GPS fix when you save. Enable **Precise Location** for BridgeThing to save a pin. Ramp details can be saved when GPS is unavailable.

To view the spot, open Roadline's app settings in BridgeThing while connected. Tap **Open in Apple Maps** if there is a saved pin. In the simulator, switch between **GPS available** and **No GPS** to try both parking flows.

For a single press, assign **Save parking** under **Settings → Presets**. The **Parking** shortcut opens the screen so you can enter ramp details first. Roadline syncs a locally saved spot to the iPhone in the background.

## Queue and dial

Queue opens with the first track selected. Tap a title or press the dial to skip to that song. Queue and playlist tracks show artwork when BridgeThing supplies it. Swipe left on a row in the simulator to remove that song. For actual Spotify playback, remove queued songs in Spotify on the iPhone. BridgeThing's player API can read and add to the queue, and exposes no remove command.

The Now Playing dial requests two percentage points per tick when BridgeThing reports an output level and supports setting it. Otherwise the dial sends the existing volume-up and volume-down commands, whose step size is set by the audio output.

## Calls and messages

When Roadline is open, incoming calls show the caller on the left and Accept and Decline on the right. Once connected, the right side shows the duration and End call. BridgeThing supplies the caller name or number. Roadline uses initials when it has a name. Texts and iMessages show a brief banner with the information iOS shares. The BridgeThing companion plays a notification tone if available or says “Message” if speech is available. BridgeThing can lower audio it streams during the alert. Use **Settings → Message banners** to turn off the banners and their sound. In the simulator, use the **Phone** panel to try a message, incoming call, or remote hang-up.

The simulator and device use the same interface. The simulator uses `web/src/mock.js` for sample playback, and the device uses `web/src/bridge.js` for the BridgeThing connection. The input mapping is in `web/src/input.js`.

## Hardware

Start with [Windows setup and hardware testing](docs/HARDWARE.md). See the [platform comparison and compatibility notes](docs/PLATFORM.md) and [changelog](CHANGELOG.md).

Roadline is an independent project. BridgeThing and its SDK are by Joey Eamigh and contributors under the MIT license. [BridgeThing source](https://github.com/JoeyEamigh/bridgething)
