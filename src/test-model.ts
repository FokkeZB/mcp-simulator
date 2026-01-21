#!/usr/bin/env node
import 'dotenv/config';
import Anthropic from '@anthropic-ai/sdk';

const modelsToTry = [
  'claude-3-5-sonnet-20241022',
  'claude-3-5-sonnet-20240620',
  'claude-3-opus-20240229',
  'claude-3-sonnet-20240229',
  'claude-3-haiku-20240307',
  'claude-2.1',
  'claude-2.0',
  'claude-instant-1.2',
];

async function testModels() {
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (!apiKey) {
    console.error('Error: ANTHROPIC_API_KEY not set in environment');
    process.exit(1);
  }

  console.log(`Testing API key: ${apiKey.substring(0, 10)}...\n`);

  const client = new Anthropic({ apiKey });

  for (const model of modelsToTry) {
    try {
      console.log(`Testing ${model}...`);
      await client.messages.create({
        model,
        max_tokens: 10,
        messages: [{ role: 'user', content: 'Hi' }],
      });
      console.log(`✅ ${model} - WORKS!\n`);
      console.log(`Add to .env: CLAUDE_MODEL=${model}\n`);
      break; // Found a working model
    } catch (error: any) {
      if (error.status === 404) {
        console.log(`❌ ${model} - Not available\n`);
      } else {
        console.log(`❌ ${model} - Error: ${error.message}\n`);
      }
    }
  }
}

testModels().catch(console.error);
