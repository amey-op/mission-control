#!/usr/bin/env node
/**
 * tail-transcript.js - print the last N messages of a Claude Code transcript
 * as compact JSON. Read only; never modifies transcripts. No dependencies.
 *
 * Usage:
 *   node scripts/tail-transcript.js <session-id | agent-id | path> [N=10] [--maxlen=300] [--root=DIR]
 *
 *   <session-id>  main-chat id (<id>.jsonl under ~/.claude/projects/<project>/)
 *   <agent-id>    subagent id, with or without "agent-" prefix
 *                 (<session>/subagents/agent-<id>.jsonl)
 *   <path>        explicit .jsonl path
 *   Id prefixes are accepted if unambiguous (newest file wins on ties).
 *
 * Output: one JSON object {file, kind, total, shown, messages:[...]}; each
 * message: {role, time, text?, tools?, results?, usage?}
 *   text     trimmed text blocks (thinking omitted; counted in "thinking")
 *   tools    [{name, input}] with a short input summary
 *   results  [{ok, size}] for tool results (size = chars of content)
 *   usage    {in, out, cacheRead, cacheWrite} where present
 * Consecutive lines of one assistant API message are merged.
 * Non-message records (attachments, snapshots, titles) are skipped.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const args = process.argv.slice(2);
const opt = {};
const pos = [];
for (const a of args) {
  const m = /^--(\w+)=(.*)$/.exec(a);
  if (m) opt[m[1]] = m[2]; else pos.push(a);
}
if (!pos.length || /^(-h|--help)$/.test(pos[0])) {
  console.error('usage: node tail-transcript.js <session-id|agent-id|path> [N=10] [--maxlen=300] [--root=DIR]');
  process.exit(pos.length ? 0 : 2);
}
const target = pos[0];
const N = Math.max(1, parseInt(pos[1], 10) || 10);
const MAXLEN = parseInt(opt.maxlen, 10) || 300;
const ROOT = opt.root || path.join(os.homedir(), '.claude', 'projects');

function walk(dir, out, depth) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth < 4) walk(p, out, depth + 1); }
    else if (e.name.endsWith('.jsonl')) out.push(p);
  }
}

function resolve(t) {
  if (/\.jsonl$/i.test(t) || t.includes('/') || t.includes('\\')) {
    if (fs.existsSync(t)) return t;
    throw new Error('file not found: ' + t);
  }
  const id = t.replace(/^agent-/, '').toLowerCase();
  const all = [];
  walk(ROOT, all, 0);
  const hits = all.filter((f) => {
    const b = path.basename(f, '.jsonl').replace(/^agent-/, '').toLowerCase();
    return b === id || (id.length >= 6 && b.startsWith(id));
  });
  if (!hits.length) throw new Error('no transcript matching "' + t + '" under ' + ROOT);
  hits.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return hits[0];
}

const clip = (s, n) => {
  s = String(s).replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n) + '...(+' + (s.length - n) + ')' : s;
};

function summarizeInput(inp) {
  if (inp == null) return '';
  if (typeof inp !== 'object') return clip(inp, 80);
  const key = ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description', 'prompt', 'skill'].find((k) => inp[k] != null);
  if (key) return clip(key + '=' + inp[key], 100);
  return clip(JSON.stringify(inp), 100);
}

function sizeOf(c) {
  if (typeof c === 'string') return c.length;
  if (Array.isArray(c)) return c.reduce((n, b) => n + (b && typeof b.text === 'string' ? b.text.length : 0), 0);
  return c == null ? 0 : JSON.stringify(c).length;
}

const file = resolve(target);
const lines = fs.readFileSync(file, 'utf8').split('\n');
const msgs = [];
let lastKey = null;
for (const line of lines) {
  if (!line.trim()) continue;
  let o;
  try { o = JSON.parse(line); } catch { continue; }
  if ((o.type !== 'user' && o.type !== 'assistant') || !o.message) continue;
  const m = o.message;
  const blocks = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : (m.content || []);
  const key = o.type === 'assistant' && m.id ? m.id : null;
  let cur;
  if (key && key === lastKey) cur = msgs[msgs.length - 1];
  else {
    cur = { role: o.type, time: o.timestamp };
    msgs.push(cur);
  }
  lastKey = key;
  for (const b of blocks) {
    if (!b) continue;
    if (b.type === 'text' && b.text) cur.text = (cur.text ? cur.text + ' ' : '') + b.text;
    else if (b.type === 'thinking') cur.thinking = (cur.thinking || 0) + 1;
    else if (b.type === 'tool_use') (cur.tools = cur.tools || []).push({ name: b.name, input: summarizeInput(b.input) });
    else if (b.type === 'tool_result') (cur.results = cur.results || []).push({ ok: !b.is_error, size: sizeOf(b.content) });
  }
  if (m.usage) {
    const u = m.usage;
    cur.usage = { in: u.input_tokens, out: u.output_tokens, cacheRead: u.cache_read_input_tokens, cacheWrite: u.cache_creation_input_tokens };
  }
}
const out = msgs
  .filter((m) => m.text || m.tools || m.results || m.thinking)
  .map((m) => {
    if (m.text) m.text = clip(m.text, MAXLEN);
    return m;
  });
const shown = out.slice(-N);
process.stdout.write(JSON.stringify({ file, kind: /subagents/.test(file) ? 'subagent' : 'main', total: out.length, shown: shown.length, messages: shown }) + '\n');
