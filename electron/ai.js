// Latent: AI helpers in the main process. Names exported photos with Claude; the API key comes from the environment or the keys tool and never reaches the page.
import Anthropic from '@anthropic-ai/sdk';
import {execFile} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const KEYS = path.join(os.homedir(), '.claude', 'brain', 'bin', 'keys');
const MODEL = 'claude-opus-5-5';
let client = null;

export function aiAvailable() {
  return !!process.env.ANTHROPIC_API_KEY || (process.platform !== 'win32' && fs.existsSync(KEYS));
}

function keyFromTool() {
  return new Promise(res => execFile(KEYS, ['run', 'anthropic', '--', '/bin/sh', '-c', 'printf %s "$ANTHROPIC_API_KEY"'], {timeout: 20000}, (e, out) => res(e ? '' : String(out).trim())));
}

async function getClient() {
  if (client) return client;
  if (process.env.ANTHROPIC_API_KEY) return (client = new Anthropic());
  const apiKey = await keyFromTool();
  if (!apiKey) throw new Error('No Anthropic API key');
  return (client = new Anthropic({apiKey}));
}

export async function aiName(jpeg, meta = {}) {
  const c = await getClient();
  const hints = [meta.title && `Title: ${meta.title}`, meta.caption && `Caption: ${meta.caption}`, meta.keywords?.length && `Keywords: ${meta.keywords.join(', ')}`].filter(Boolean).join('\n');
  const res = await c.beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    output_config: {effort: 'low'},
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: 'You name photo files. Reply with only the name: 2 to 5 lowercase English words joined by hyphens that describe the main subject and the scene, like misty-pine-forest-morning. No extension, date, camera or quotes.',
    messages: [{role: 'user', content: [
      {type: 'image', source: {type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64')}},
      {type: 'text', text: hints ? `Name this photo.\n${hints}` : 'Name this photo.'},
    ]}],
  });
  if (res.stop_reason === 'refusal') return null;
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join(' ');
  const words = text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/).filter(Boolean).slice(0, 6);
  return words.length ? words.join('-') : null;
}
