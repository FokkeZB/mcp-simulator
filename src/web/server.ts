import 'dotenv/config';
import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import Anthropic from '@anthropic-ai/sdk';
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

// Get current time
app.get('/api/time', async (req, res) => {
  try {
    const stateManager = mcpClient.getServer().getStateManager();
    const currentTime = stateManager.getCurrentTime();

    res.json({
      current_time: new Date(currentTime).toISOString(),
      unix_timestamp: currentTime,
      human_readable: new Date(currentTime).toLocaleString(),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Reset time to current moment
app.post('/api/time/reset', async (req, res) => {
  try {
    const stateManager = mcpClient.getServer().getStateManager();
    stateManager.setInternalTime(null);
    await stateManager.save();
    broadcastStateUpdate();

    res.json({
      message: 'Time reset to current moment',
      current_time: new Date().toISOString(),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Advance time
app.post('/api/time/set', async (req, res) => {
  try {
    const { hours = 0, days = 0, months = 0 } = req.body;
    const stateManager = mcpClient.getServer().getStateManager();

    const msToAdd =
      hours * 60 * 60 * 1000 +
      days * 24 * 60 * 60 * 1000 +
      months * 30 * 24 * 60 * 60 * 1000;

    const previousTime = stateManager.getCurrentTime();
    const newTime = stateManager.advanceTime(msToAdd);
    await stateManager.save();
    broadcastStateUpdate();

    res.json({
      previous_time: new Date(previousTime).toISOString(),
      new_time: new Date(newTime).toISOString(),
      advanced_by: { hours, days, months, total_milliseconds: msToAdd },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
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

// Get action states
app.get('/api/action-states', async (req, res) => {
  try {
    const stateManager = mcpClient.getServer().getStateManager();
    const states = stateManager.getAllActionStates();
    const statesArray = Array.from(states.entries()).map(([key, value]) => ({
      key,
      value,
    }));
    res.json(statesArray);
  } catch (error) {
    res.status(500).json({ error: 'Failed to get action states' });
  }
});

// Clear a specific action state
app.delete('/api/action-states/:key', async (req, res) => {
  try {
    const stateManager = mcpClient.getServer().getStateManager();
    const deleted = stateManager.clearActionState(decodeURIComponent(req.params.key));

    if (deleted) {
      await stateManager.save();
      broadcastStateUpdate();
      res.json({ success: true, message: 'Action state cleared' });
    } else {
      res.status(404).json({ error: 'Action state not found' });
    }
  } catch (error) {
    res.status(500).json({ error: 'Failed to clear action state' });
  }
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

// List available models using Anthropic API
app.post('/api/models/discover', async (req, res) => {
  const { apiKey } = req.body;

  const actualApiKey = apiKey || process.env.ANTHROPIC_API_KEY;

  if (!actualApiKey) {
    return res.status(400).json({ error: 'API key required' });
  }

  console.error('[Web] Fetching available models from Anthropic API...');

  try {
    const response = await fetch('https://api.anthropic.com/v1/models', {
      headers: {
        'x-api-key': actualApiKey,
        'anthropic-version': '2023-06-01',
      },
    });

    if (!response.ok) {
      const error = await response.text();
      console.error('[Web] Failed to fetch models:', error);
      return res.status(response.status).json({ error: 'Failed to fetch models' });
    }

    const data = await response.json() as any;
    console.error(`[Web] Fetched ${data.data.length} models`);

    // Categorize models by tier based on model ID patterns
    const models = data.data.map((model: any) => {
      let tier = 'standard';

      if (model.id.includes('opus')) {
        tier = 'premium';
      } else if (model.id.includes('claude-3-5')) {
        tier = 'premium';
      } else if (model.id.includes('claude-2') || model.id.includes('instant')) {
        tier = 'legacy';
      }

      return {
        id: model.id,
        name: model.display_name,
        tier,
        created_at: model.created_at,
      };
    });

    const defaultModel =
      process.env.CLAUDE_MODEL ||
      models.find((m: any) => m.tier === 'premium')?.id ||
      models[0]?.id ||
      '';

    console.error(`[Web] Default model: ${defaultModel}`);

    res.json({
      models,
      default: defaultModel,
    });
  } catch (error: any) {
    console.error('[Web] Error fetching models:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch models' });
  }
});

// Chat endpoint with streaming
app.post('/api/chat', async (req, res) => {
  const { message, apiKey, model } = req.body;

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
  console.error(`[Web] Using model: ${model || 'default'}`);

  // Set up SSE
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  try {
    const orchestrator = new AgentOrchestrator(actualApiKey, mcpClient, model);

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
