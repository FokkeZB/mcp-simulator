import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { MCPSimulatorServer } from '../server.js';

export class MCPClientWrapper {
  private client: Client;
  private server: MCPSimulatorServer;
  private serverTransport: InMemoryTransport;
  private clientTransport: InMemoryTransport;

  constructor() {
    // Create in-memory transports for client and server
    [this.clientTransport, this.serverTransport] = InMemoryTransport.createLinkedPair();

    // Create server instance
    this.server = new MCPSimulatorServer();

    // Create client instance
    this.client = new Client(
      {
        name: 'mcp-simulator-web-client',
        version: '0.1.0',
      },
      {
        capabilities: {},
      }
    );
  }

  async connect(): Promise<void> {
    // Connect server to its transport
    await this.server.connectTransport(this.serverTransport);

    // Connect client to its transport
    await this.client.connect(this.clientTransport);
  }

  async searchActions(query: string, limit: number = 5): Promise<string> {
    const result = await this.client.callTool({
      name: 'search_actions',
      arguments: { query, limit },
    });

    const content = result.content as Array<{ type: string; text?: string }>;
    return content
      .filter((c) => c.type === 'text')
      .map((c) => c.text || '')
      .join('\n');
  }

  async executeAction(
    actionName: string,
    parameters: Record<string, unknown> = {}
  ): Promise<string> {
    const result = await this.client.callTool({
      name: 'execute_action',
      arguments: { action_name: actionName, parameters },
    });

    const content = result.content as Array<{ type: string; text?: string }>;
    return content
      .filter((c) => c.type === 'text')
      .map((c) => c.text || '')
      .join('\n');
  }

  async getSystemTime(): Promise<string> {
    const result = await this.client.callTool({
      name: 'get_system_time',
      arguments: {},
    });

    const content = result.content as Array<{ type: string; text?: string }>;
    return content
      .filter((c) => c.type === 'text')
      .map((c) => c.text || '')
      .join('\n');
  }

  async advanceSystemTime(
    hours: number = 0,
    days: number = 0,
    months: number = 0
  ): Promise<string> {
    const result = await this.client.callTool({
      name: 'advance_system_time',
      arguments: { hours, days, months },
    });

    const content = result.content as Array<{ type: string; text?: string }>;
    return content
      .filter((c) => c.type === 'text')
      .map((c) => c.text || '')
      .join('\n');
  }

  async listTools() {
    return await this.client.listTools();
  }

  getClient(): Client {
    return this.client;
  }

  getServer(): MCPSimulatorServer {
    return this.server;
  }
}
