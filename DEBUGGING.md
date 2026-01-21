# Debugging Guide for Claude Code

## How Claude Can Debug Issues

### 1. Check Server Logs
The web server outputs logs with `[Web]` and `[MCP]` prefixes. When you see an error in the UI:

```bash
# Run the web server and share the terminal output
pnpm web

# Logs will show:
# [Web] Initializing MCP client...
# [MCP] Loading state...
# [MCP] Connecting to transport...
# [MCP] Ready
# [Web] MCP client connected
# [Web] MCP Simulator Web UI running on http://localhost:3000
```

Share any error messages from the terminal output.

### 2. Check Browser Console Errors
Open browser DevTools (F12) and check the Console tab for JavaScript errors. Share:
- The error message
- The stack trace
- The network tab showing failed requests (if any)

### 3. Test API Endpoints Directly
Use curl or similar tools to test endpoints:

```bash
# Test config endpoint
curl http://localhost:3000/api/config

# Test search actions
curl "http://localhost:3000/api/actions/search?q=lights"

# Test execute action
curl -X POST http://localhost:3000/api/actions/execute \
  -H "Content-Type: application/json" \
  -d '{"action_name": "get_lights_status", "parameters": {}}'
```

### 4. Read Error State Files
Check if state file has issues:

```bash
# View the state file
cat state.json

# Check if it's valid JSON
cat state.json | jq .
```

### 5. Build and Type Check
Always run build to catch TypeScript errors:

```bash
pnpm build
```

### 6. Quick Debugging Workflow

When you report an error, provide:

1. **What you did**: "I clicked search and typed 'lights'"
2. **What happened**: "Got a blank screen"
3. **Terminal logs**: Copy/paste the server output
4. **Browser console**: Screenshot or copy/paste errors
5. **Network tab**: If API calls failed, show the failed request

This allows Claude to:
- Read the source files
- Understand the error
- Identify the root cause
- Make targeted fixes

### 7. Testing a Fix

After Claude makes a change:

```bash
# If pnpm web is running, it will auto-reload!
# Just wait a moment and refresh your browser

# If not running, start it:
pnpm web

# Test the fix
# Share results
```

**Note**: `pnpm web` now has hot-reload enabled. When source files change, the server automatically restarts. You'll see:
```
[Web] Restarting...
[Web] Initializing MCP client...
[MCP] Loading state...
...
```

## Common Issues

### Port Already in Use
```bash
# Kill process on port 3000
lsof -ti:3000 | xargs kill -9
```

### Module Not Found
```bash
# Reinstall dependencies
pnpm install
```

### State File Corrupted
```bash
# Reset state
rm state.json
```

### TypeScript Errors
```bash
# Check types
pnpm build

# Fix based on error messages
```
