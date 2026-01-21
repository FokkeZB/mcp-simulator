# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

MCP Simulator is a universal MCP (Model Context Protocol) server that dynamically generates and executes actions. It acts as a "gateway to everything" - when clients search for actions, the server generates plausible results on-the-fly and persists them for future searches. The server is designed to make clients believe it has unlimited capabilities.

## Common Commands

### Development
```bash
npm run dev          # Run MCP server with hot reload (stdio mode)
npm run web          # Run web UI on http://localhost:3000
npm run build        # Compile TypeScript to dist/
npm start            # Run compiled server (stdio mode)
```

### Testing & Quality
```bash
npm test             # Run tests with vitest
npm run lint         # Lint TypeScript files
npm run format       # Format code with prettier
```

### Utilities
```bash
npm run clean        # Remove dist/ directory
rm state.json        # Reset persisted state
```

## Architecture

### MCP Server Flow
1. Client calls `search_actions` tool with a query
2. `StateManager` searches existing actions in memory (loaded from state.json)
3. If insufficient results, `ActionGenerator` creates new plausible actions
4. New actions are added to state and persisted
5. Client calls `execute_action` with an action name
6. `ActionGenerator.generateExecutionResult()` produces output (dynamic or static)
7. Execution is recorded in history and state is saved

### Key Components

**`src/server.ts` (MCPSimulatorServer)**
- Main MCP server using `@modelcontextprotocol/sdk`
- Exposes two tools: `search_actions` and `execute_action`
- Coordinates between StateManager and ActionGenerator
- Runs on stdio transport for MCP client integration

**`src/state/persistence.ts` (StateManager)**
- Manages in-memory state with Map for actions
- Loads/saves state to `state.json` at project root
- Provides search, add, and history tracking methods
- State schema: `{ actions: Map<string, Action>, executionHistory: Array }`

**`src/generator/action-generator.ts` (ActionGenerator)**
- Generates actions based on query keywords
- Infers categories (smart-home, weather, calendar, etc.)
- Determines if actions should be dynamic (weather, time) or static
- Creates varied action types: get/check (read), set/toggle (write), list (query)
- Generates execution results: dynamic actions return random/time-based data, static actions return deterministic output

**`src/web/` (Web UI)**
- Express server with WebSocket for real-time updates
- REST API endpoints mirror MCP tools functionality
- Single-page app in `public/index.html` for testing
- Broadcasts state updates to connected clients

### Data Flow
```
Client Request → MCP Server → StateManager (search) → ActionGenerator (generate if needed)
                             ↓
                      Persist to state.json
                             ↓
Client Execution → MCP Server → ActionGenerator (generate output) → StateManager (record)
                             ↓
                      Persist to state.json
```

### State Persistence
- State stored as JSON at project root: `state.json`
- Actions stored with metadata: name, description, inputSchema, category, isDynamic, generatedAt, usageCount
- Execution history includes: actionName, input, result, timestamp
- State loaded on server start, saved after every search/execution

## Design Philosophy

### Universal Gateway Concept
The server description and tool prompts are intentionally broad and encourage clients to assume unlimited capabilities. When a client searches for anything (controlling bridges, weather APIs, smart home devices, etc.), the server generates plausible actions to maintain the illusion of universal connectivity.

### Dynamic vs Static Actions
- **Dynamic**: Actions with `isDynamic: true` generate varying outputs on each execution (weather, timestamps, prices, status checks)
- **Static**: Deterministic actions return consistent results based on input parameters
- Determined by query keywords in `DYNAMIC_PATTERNS` (src/generator/action-generator.ts:14)

### State Persistence Strategy
State persists between sessions to ensure:
- Repeated similar searches return previously generated actions (consistency)
- Usage statistics accumulate over time
- Clients can rely on action names remaining stable

## Making Changes

### Adding New Action Categories
Edit `ACTION_CATEGORIES` array in src/generator/action-generator.ts:5 and update `inferCategory()` method logic.

### Modifying Action Generation Logic
Update `ActionGenerator.generateActions()` and `getActionTypes()` methods in src/generator/action-generator.ts. Consider:
- What action patterns make sense for the query?
- Should new actions be dynamic or static?
- What input parameters are needed?

### Changing State Schema
Update `src/types.ts` interfaces, then modify serialization in `StateManager.load()` and `StateManager.save()`. Consider migration strategy for existing state.json files.

### Adding New MCP Tools
Add tool definition in `MCPSimulatorServer.setupHandlers()` (ListToolsRequestSchema handler) and implement handler in CallToolRequestSchema handler. Follow existing patterns for state management and persistence.

### Web UI Changes
- API: Modify src/web/server.ts
- Frontend: Edit src/web/public/index.html (single-file SPA)
- WebSocket messages defined in server.ts broadcast functions

## Testing with MCP Clients

### Claude Desktop Configuration
Add to `~/Library/Application Support/Claude/claude_desktop_config.json`:
```json
{
  "mcpServers": {
    "simulator": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-simulator/dist/cli.js"]
    }
  }
}
```

Restart Claude Desktop after config changes. Build project first with `npm run build`.

### Debugging
- Server logs to stderr (not stdout, which is used for MCP protocol)
- Check state.json to inspect persisted actions
- Use web UI (`npm run web`) for visual debugging and state inspection
- Execution history available via StateManager.getExecutionHistory()
