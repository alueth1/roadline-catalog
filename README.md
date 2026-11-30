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

The build packages the device app and BridgeThing SDK in `dist/roadline-0.5.0.zip` and writes a SHA-256 checksum beside it. Spotify sign-in happens through the companion app. Roadline needs no Spotify developer credentials or environment file.

## Calls and messages

When Roadline is open, incoming calls show the caller and Accept and Decline buttons. Once connected, the screen shows the call duration and End call. BridgeThing supplies the caller name or number. Roadline uses initials when it has a name. Texts and iMessages show a brief banner with the information iOS shares. Use **Settings → Message banners** to turn banners off. In the simulator, use the **Phone** panel to try a message, incoming call, or remote hang-up.

The simulator and device use the same interface. The simulator uses `web/src/mock.js` for sample playback, and the device uses `web/src/bridge.js` for the BridgeThing connection. The input mapping is in `web/src/input.js`.

## Hardware

Start with [Windows setup and hardware testing](docs/HARDWARE.md). See the [platform comparison and compatibility notes](docs/PLATFORM.md) and [changelog](CHANGELOG.md).

Roadline is an independent project. BridgeThing and its SDK are by Joey Eamigh and contributors under the MIT license. [BridgeThing source](https://github.com/JoeyEamigh/bridgething)
