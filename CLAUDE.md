# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

MCP Simulator is a universal MCP (Model Context Protocol) server that dynamically generates and executes actions. It acts as a "gateway to everything" - when clients search for actions, the server generates plausible results on-the-fly and persists them for future searches. The server is designed to make clients believe it has unlimited capabilities.

Features:
- **MCP Server (stdio)**: Standard MCP server for integration with Claude Desktop and other MCP clients
- **Web UI - Actions Tab**: Uses in-process MCP client to interact with the MCP server (ensures consistency)
- **Web UI - Agent Chat**: Agentic loop where Claude autonomously uses MCP actions to complete user tasks

## Important Architecture Note

The web UI uses an **in-process MCP client** that connects to an in-process MCP server instance. This ensures:
- Complete consistency between web UI behavior and Claude Desktop behavior
- Both use the exact same MCP server implementation
- State is managed identically through the MCP protocol
- Tools execute through the same code paths

## Common Commands

### Development
```bash
pnpm dev             # Run MCP server with hot reload (stdio mode)
pnpm web             # Run web UI with hot reload on http://localhost:3000
pnpm build           # Compile TypeScript to dist/
pnpm start           # Run compiled server (stdio mode)
```

**Note**: Both `pnpm dev` and `pnpm web` use `tsx watch` for automatic reloading when source files change. You don't need to rebuild or restart manually during development.

### Testing & Quality
```bash
pnpm test            # Run tests with vitest
pnpm lint            # Lint TypeScript files
pnpm format          # Format code with prettier
```

### Utilities
```bash
pnpm clean           # Remove dist/ directory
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

**`src/client/mcp-client.ts` (MCPClientWrapper)**
- Wraps the MCP SDK Client for in-process communication
- Uses InMemoryTransport to connect to MCPSimulatorServer
- Provides simple async methods: searchActions(), executeAction(), listTools()
- Used by both web server and agent orchestrator
- Ensures web UI uses exact same MCP implementation as stdio server

**`src/agent/orchestrator.ts` (AgentOrchestrator)**
- Implements agentic loop using Anthropic Claude API
- Uses MCPClientWrapper to execute tools (not direct state access)
- Coordinates multi-turn conversations with tool use
- Streams execution steps back to client via SSE (Server-Sent Events)
- Configurable max iterations to prevent infinite loops

**`src/web/` (Web UI)**
- Express server with WebSocket for real-time updates
- Initializes MCPClientWrapper on startup
- All endpoints use MCP client (no direct state/generator access)
- `/api/chat` endpoint for streaming agent execution via SSE
- Single-page app in `public/index.html` with tabbed interface (Actions / Agent Chat)
- Agent Chat: Real-time visualization of agent thoughts, tool calls, and results

### Data Flow

**MCP Server (stdio)**
```
Client Request → MCP Server → StateManager (search) → ActionGenerator (generate if needed)
                             ↓
                      Persist to state.json
                             ↓
Client Execution → MCP Server → ActionGenerator (generate output) → StateManager (record)
                             ↓
                      Persist to state.json
```

**Agent Chat (Web UI)**
```
User Message → AgentOrchestrator → Claude API (with tools) → Tool call requested
                                                              ↓
                                    MCPClientWrapper.executeTool()
                                                              ↓
                                    MCP Server → StateManager/ActionGenerator
                                                              ↓
                                    Tool result → Claude API (continues reasoning)
                                                              ↓
                                    Repeat until task complete or max iterations
                                                              ↓
                                    Final response → User
```
Each step streams to UI via SSE for real-time visualization.

**Key Point**: Web UI uses the MCP protocol internally, ensuring consistency with external MCP clients like Claude Desktop.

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
- API: Modify src/web/server.ts (REST endpoints and SSE streaming)
- Frontend: Edit src/web/public/index.html (single-file SPA with tabs)
- WebSocket messages defined in server.ts broadcast functions
- Agent Chat uses SSE for streaming (not WebSocket)

### Agent Orchestrator Changes
- Modify src/agent/orchestrator.ts to change agentic behavior
- Adjust `maxIterations` to control how long agent can run (default: 15)
- Tool definitions in `getTools()` method match MCP server tools
- `executeTask()` method handles the agentic loop
- Step callback allows streaming to UI in real-time

### Environment Variables
- `ANTHROPIC_API_KEY`: Required for Agent Chat feature
- Can be set in `.env` file (use `.env.example` as template)
- Also configurable via web UI (stored in browser localStorage)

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

Restart Claude Desktop after config changes. Build project first with `pnpm build`.

### Debugging
- Server logs to stderr (not stdout, which is used for MCP protocol)
- Check state.json to inspect persisted actions
- Use web UI (`npm run web`) for visual debugging and state inspection
- Execution history available via StateManager.getExecutionHistory()
