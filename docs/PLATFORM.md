# Car Thing platform review

Reviewed November 27, 2026. Roadline targets BridgeThing's existing webapp system and iPhone companion.

| Project | What the project documents | Fit |
| --- | --- | --- |
| BridgeThing | MIT daemon and SDK, stable 0.17.1 + image 0.2.6 and iOS 18+ TestFlight companion. Supports bundled webapps and reconnection through the iPhone. [Source](https://github.com/JoeyEamigh/bridgething) · [Releases](https://bridgething.com/releases/) | Best fit for building a custom player without maintaining a phone app or desktop service. |
| Mira | 1.2.1 release. Its release repo is Apache 2.0 and its daemon is GPLv3. It observes Spotify Connect and uses Bluetooth tethering for internet on iPhone. The project documents occasional reconnect and wake failures. [Releases](https://github.com/mira-thing/mira-releases) · [Daemon](https://github.com/mira-thing/mira-daemon) | Standalone alternative if cellular tethering is acceptable. Custom UI changes run through its firmware project. |
| Nocturne | GPLv3 project with separate Nocturne API terms. The reviewed releases show 4.1.10. The iPhone companion is distributed through TestFlight and requires a Lifetime purchase or Nocturne+ subscription. [Releases](https://github.com/usenocturne/nocturne/releases) · [Companion](https://usenocturne.com/app) | Useful existing player with more phone-side dependencies and paid tiers. |
| Terbium | AGPLv3, browser-based USB firmware utility. [Project](https://thinglabs.sh/) · [Source](https://github.com/zephyraoss/terbium) | Relevant to firmware preparation. Roadline uses no flasher at runtime. |
| DeskThing | MIT desktop host, reviewed release 0.11.17. Its Spotify app uses a Spotify developer app and a connected computer. [Releases](https://github.com/ItsRiprod/DeskThing/releases) · [Spotify setup](https://carthing.wiki/thinglabs-apps/deskthing/apps/spotify/) | Fits a desk setup where the host is available. |

## Implementation and limitations

The upstream BridgeThing scaffold uses Vite, React, and Tailwind. Roadline uses browser modules so its simulator runs without package installation. The device build uses the BridgeThing TypeScript SDK with esbuild and BridgeThing's normal manifest and catalog. [BridgeThing SDK](https://bridgething.com/docs/sdk/) · [Catalog format](https://bridgething.com/docs/publishing-apps/)

| Feature | Roadline 0.3.0 |
| --- | --- |
| Playback | Subscribes to BridgeThing's snapshots and estimates progress between updates. Clears current media on reported connection loss. |
| Library and queue | Uses the folders, search results, favorites, history, and queue returned by the provider. Supports append and conditionally queue selection. Spotify's documented public queue API supports reading and appending. |
| Volume | Sends relative volume commands to BridgeThing, which can route them as iPhone media-key presses. The car system can still own volume. |
| Account and storage | BridgeThing handles Bluetooth and Spotify sign-in. Roadline stores presets and display preferences locally with BridgeThing key/value storage on device. |
| Voice | Uses BridgeThing's microphone and command processing. Roadline handles supported navigation and search results. |

Future direct Web API work would need to account for Spotify's 2026 Development Mode limits, including app-owner Premium and restricted playlist access. [Playback SDK](https://bridgething.com/docs/player/) · [Spotify migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide) · [Spotify developer policy](https://developer.spotify.com/policy)
