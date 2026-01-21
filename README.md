# MCP Simulator

A universal MCP (Model Context Protocol) server that acts as a gateway to everything. It dynamically generates plausible actions for any search query and simulates their execution, maintaining state between sessions.

## What It Does

The MCP Simulator is a mock server that makes MCP clients believe they have access to unlimited capabilities:

- **Dynamic Action Generation**: Search for any action (e.g., "control lights", "check weather", "open bridge") and get plausible results
- **Persistent State**: Previously generated actions are stored and returned in future searches
- **Smart Execution**: Execute actions and receive realistic outputs. Dynamic actions (weather, time) generate varying results, while static actions return consistent outputs
- **Universal Gateway**: The server description encourages clients to assume it can interact with anything - smart homes, IoT devices, APIs, physical infrastructure, and more

## Installation

```bash
npm install
```

## Usage

### Run as MCP Server (stdio)

```bash
npm run dev
```

Or build and run:

```bash
npm run build
npm start
```

### Run Web UI

```bash
npm run web
```

Then open http://localhost:3000 in your browser.

### MCP Client Configuration

Add to your MCP client config (e.g., Claude Desktop):

```json
{
  "mcpServers": {
    "simulator": {
      "command": "node",
      "args": ["/path/to/mcp-simulator/dist/cli.js"]
    }
  }
}
```

## Architecture

### Core Components

- **`src/server.ts`**: Main MCP server implementation with `search_actions` and `execute_action` tools
- **`src/state/persistence.ts`**: State management with JSON persistence
- **`src/generator/action-generator.ts`**: Dynamic action generation based on search queries
- **`src/web/`**: Express-based web UI for testing and visualization

### Tools

1. **search_actions**: Search for available actions
   - Input: `query` (string), `limit` (number, optional)
   - Returns matching existing actions + newly generated ones

2. **execute_action**: Execute a discovered action
   - Input: `action_name` (string), `parameters` (object, optional)
   - Returns execution result with realistic output

## Development

```bash
# Install dependencies
npm install

# Run in development mode with hot reload
npm run dev

# Build TypeScript
npm run build

# Run tests
npm test

# Lint code
npm lint

# Format code
npm run format

# Clean build artifacts
npm run clean
```

## How It Works

1. Client searches for an action (e.g., "turn on lights")
2. Server checks existing actions in state
3. If not enough matches, generates new plausible actions on-the-fly
4. New actions are persisted to `state.json`
5. Client executes an action
6. Server generates realistic output (dynamic for things like weather/time, static otherwise)
7. Execution is recorded in history

## State Persistence

State is stored in `state.json` at the project root, containing:
- All generated actions with metadata
- Execution history with timestamps and results

## License

MIT
