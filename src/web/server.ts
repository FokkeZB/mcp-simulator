import 'dotenv/config';
import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { MCPClientWrapper } from '../client/mcp-client.js';
import { AgentOrchestrator } from '../agent/orchestrator.js';

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

let mcpClient: MCPClientWrapper;

app.use(express.json());
app.use(express.static('src/web/public'));

// API endpoints
app.get('/api/actions', async (req, res) => {
  try {
    // Get all actions directly from state (don't generate new ones)
    const stateManager = mcpClient.getServer().getStateManager();
    const actions = stateManager.getAllActions();
    res.json(actions);
  } catch (error) {
    res.status(500).json({ error: 'Failed to get actions' });
  }
});

app.get('/api/actions/search', async (req, res) => {
  const query = req.query.q as string;
  if (!query) {
    return res.status(400).json({ error: 'Query parameter required' });
  }

  try {
    const result = await mcpClient.searchActions(query, 5);
    const parsed = JSON.parse(result);
    broadcastStateUpdate();
    res.json(parsed.actions || []);
  } catch (error) {
    res.status(500).json({ error: 'Failed to search actions' });
  }
});

app.post('/api/actions/execute', async (req, res) => {
  const { action_name, parameters = {} } = req.body;

  try {
    const result = await mcpClient.executeAction(action_name, parameters);
    const parsed = JSON.parse(result);

    if (parsed.error) {
      return res.status(404).json({ error: parsed.error });
    }

    broadcastStateUpdate();
    res.json({
      success: true,
      output: parsed.result,
      timestamp: Date.now(),
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to execute action' });
  }
});

app.get('/api/history', (req, res) => {
  // History endpoint - not available through MCP, would need separate implementation
  res.json([]);
});

// Delete a specific action
app.delete('/api/actions/:name', async (req, res) => {
  try {
    const stateManager = mcpClient.getServer().getStateManager();
    const deleted = stateManager.deleteAction(req.params.name);

    if (deleted) {
      await stateManager.save();
      broadcastStateUpdate();
      res.json({ success: true, message: 'Action deleted' });
    } else {
      res.status(404).json({ error: 'Action not found' });
    }
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete action' });
  }
});

// Clear all state
app.delete('/api/actions', async (req, res) => {
  try {
    const stateManager = mcpClient.getServer().getStateManager();
    await stateManager.clearAllState();
    broadcastStateUpdate();
    res.json({ success: true, message: 'All state cleared' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to clear state' });
  }
});

// Check if API key is configured server-side
app.get('/api/config', (req, res) => {
  res.json({
    hasApiKey: !!process.env.ANTHROPIC_API_KEY,
  });
});

// Chat endpoint with streaming
app.post('/api/chat', async (req, res) => {
  const { message, apiKey } = req.body;

  if (!message) {
    return res.status(400).json({ error: 'Message is required' });
  }

  // Use provided API key or fallback to environment variable
  const actualApiKey = apiKey || process.env.ANTHROPIC_API_KEY;

  if (!actualApiKey) {
    return res
      .status(400)
      .json({
        error:
          'API key is required (provide in UI or set ANTHROPIC_API_KEY env variable)',
      });
  }

  // Log API key source and partial value for debugging
  const keySource = apiKey ? 'UI' : 'env';
  const keyPreview = actualApiKey ? `${actualApiKey.substring(0, 10)}...` : 'none';
  console.error(`[Web] Chat request - API key from ${keySource}: ${keyPreview}`);

  // Set up SSE
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  try {
    const orchestrator = new AgentOrchestrator(actualApiKey, mcpClient);

    await orchestrator.executeTask(message, (step) => {
      // Send step as SSE
      res.write(`data: ${JSON.stringify(step)}\n\n`);
    });

    // Send done signal
    res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
    res.end();
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error';
    res.write(
      `data: ${JSON.stringify({
        type: 'error',
        content: errorMessage,
        timestamp: Date.now(),
      })}\n\n`
    );
    res.end();
  }
});

// WebSocket for real-time updates
wss.on('connection', (ws) => {
  ws.send(
    JSON.stringify({
      type: 'connected',
      message: 'Connected to MCP Simulator',
    })
  );
});

function broadcastStateUpdate() {
  const message = JSON.stringify({
    type: 'state_update',
    timestamp: Date.now(),
  });

  wss.clients.forEach((client) => {
    if (client.readyState === 1) {
      client.send(message);
    }
  });
}

// Initialize and start
async function start() {
  // Initialize MCP client
  console.log('[Web] Initializing MCP client...');
  mcpClient = new MCPClientWrapper();
  await mcpClient.connect();
  console.log('[Web] MCP client connected');

  const PORT = process.env.PORT || 3000;
  server.listen(PORT, () => {
    console.log(`[Web] MCP Simulator Web UI running on http://localhost:${PORT}`);
  });
}

start().catch((error) => {
  console.error('[Web] Failed to start web server:', error);
  process.exit(1);
});
