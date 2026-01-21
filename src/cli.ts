#!/usr/bin/env node

import { MCPSimulatorServer } from './server.js';

async function main() {
  const server = new MCPSimulatorServer();
  await server.start();
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
