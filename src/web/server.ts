import 'dotenv/config';
import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { StateManager } from '../state/persistence.js';
import { ActionGenerator } from '../generator/action-generator.js';
import { AgentOrchestrator } from '../agent/orchestrator.js';

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

const stateManager = new StateManager();
const actionGenerator = new ActionGenerator();

app.use(express.json());
app.use(express.static('src/web/public'));

// API endpoints
app.get('/api/actions', async (req, res) => {
  const actions = stateManager.getAllActions();
  res.json(actions);
});

app.get('/api/actions/search', async (req, res) => {
  const query = req.query.q as string;
  if (!query) {
    return res.status(400).json({ error: 'Query parameter required' });
  }

  const existingActions = stateManager.searchActions(query);
  const needed = Math.max(0, 5 - existingActions.length);
  const newActions = needed > 0 ? actionGenerator.generateActions(query, needed) : [];

  for (const action of newActions) {
    stateManager.addAction(action);
  }

  await stateManager.save();
  broadcastStateUpdate();

  res.json([...existingActions, ...newActions]);
});

app.post('/api/actions/execute', async (req, res) => {
  const { action_name, parameters = {} } = req.body;

  const action = stateManager.getAction(action_name);
  if (!action) {
    return res.status(404).json({ error: 'Action not found' });
  }

  action.usageCount++;
  stateManager.addAction(action);

  const output = actionGenerator.generateExecutionResult(action, parameters);
  const result = {
    success: true,
    output,
    timestamp: Date.now(),
  };

  stateManager.recordExecution(action_name, parameters, result);
  await stateManager.save();
  broadcastStateUpdate();

  res.json(result);
});

app.get('/api/history', (req, res) => {
  const actionName = req.query.action as string | undefined;
  const history = stateManager.getExecutionHistory(actionName);
  res.json(history);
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
      .json({ error: 'API key is required (provide in UI or set ANTHROPIC_API_KEY env variable)' });
  }

  // Set up SSE
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  try {
    const orchestrator = new AgentOrchestrator(
      actualApiKey,
      stateManager,
      actionGenerator
    );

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
    actions: stateManager.getAllActions().length,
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
  await stateManager.load();

  const PORT = process.env.PORT || 3000;
  server.listen(PORT, () => {
    console.log(`MCP Simulator Web UI running on http://localhost:${PORT}`);
  });
}

start().catch((error) => {
  console.error('Failed to start web server:', error);
  process.exit(1);
});
