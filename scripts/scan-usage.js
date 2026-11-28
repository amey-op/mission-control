#!/usr/bin/env node
/**
 * scan-usage.js - sum token use per transcript. Read only. No dependencies.
 *
 * Usage: node scripts/scan-usage.js [--root=DIR]   (default ~/.claude/projects)
 *
 * Layout: <root>/<project>/<chat>.jsonl, plus <root>/<project>/<chat>/subagents/*.jsonl
 * (subagent files count toward their parent chat).
 * Output: JSON array of {day, project, chat, tokens}, one row per chat per day.
 * tokens = one total (input + output + cache read + cache write); no split, no dollars.
 * Lines of one API message share a message id and are counted once.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

function total(u) {
  return (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
}

function readJsonl(file, project, chat, seen, acc) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return; }
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const m = o && o.type === 'assistant' ? o.message : null;
    if (!m || !m.usage || typeof o.timestamp !== 'string') continue;
    if (m.id) { if (seen.has(m.id)) continue; seen.add(m.id); }
    const t = total(m.usage);
    if (!t) continue;
    const day = o.timestamp.slice(0, 10);
    const key = day + '\n' + project + '\n' + chat;
    const row = acc.get(key) || { day, project, chat, tokens: 0 };
    row.tokens += t;
    acc.set(key, row);
  }
}

function scan(root) {
  const acc = new Map();
  const seen = new Set();
  let projects = [];
  try { projects = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()); } catch { return []; }
  for (const p of projects) {
    const pdir = path.join(root, p.name);
    let ents = [];
    try { ents = fs.readdirSync(pdir, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (e.isFile() && e.name.endsWith('.jsonl')) {
        readJsonl(path.join(pdir, e.name), p.name, e.name.slice(0, -6), seen, acc);
      } else if (e.isDirectory()) {
        const sub = path.join(pdir, e.name, 'subagents');
        let files = [];
        try { files = fs.readdirSync(sub).filter((f) => f.endsWith('.jsonl')); } catch { continue; }
        for (const f of files) readJsonl(path.join(sub, f), p.name, e.name, seen, acc);
      }
    }
  }
  return [...acc.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.chat < b.chat ? -1 : a.chat > b.chat ? 1 : 0));
}

module.exports = { scan };

if (require.main === module) {
  const opt = process.argv.slice(2).find((a) => a.startsWith('--root='));
  const root = opt ? opt.slice(7) : path.join(os.homedir(), '.claude', 'projects');
  process.stdout.write(JSON.stringify(scan(root)) + '\n');
}
