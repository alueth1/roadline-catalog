import { BridgethingClient } from '@bridgething/client';
import { startApp } from './app.js';
import { createBridgePlayback } from './bridge.js';
import { createDeviceParking } from './parking.js';

const client = new BridgethingClient();
startApp(createBridgePlayback(client), { parkingService: createDeviceParking(client) });
