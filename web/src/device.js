import { BridgethingClient } from '@bridgething/client';
import { startApp } from './app.js';
import { createBridgePlayback } from './bridge.js';
import { createDeviceMaps } from './map-service.js';
import { createTripSync } from './trip-sync.js';

const client = new BridgethingClient();
startApp(createBridgePlayback(client), { maps: createDeviceMaps(client), tripSync: createTripSync(client) });
