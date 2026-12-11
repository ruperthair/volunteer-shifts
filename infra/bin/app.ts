import { buildApp } from '../lib/app.ts';
import { loadConfig } from '../lib/config.ts';

buildApp(loadConfig());
