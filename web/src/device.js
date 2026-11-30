import { BridgethingClient } from '@bridgething/client';
import { startApp } from './app.js';
import { createBridgePlayback } from './bridge.js';

startApp(createBridgePlayback(new BridgethingClient()));
