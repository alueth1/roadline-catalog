import { BridgethingClient } from '@bridgething/client';
import { startApp } from './app.js';
import { createBridgePlayback } from './bridge.js';
import { createDeviceMaps } from './map-service.js';

const client = new BridgethingClient();
startApp(createBridgePlayback(client), { maps: createDeviceMaps(client) });
