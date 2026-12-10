// Global high score board for BikeSanity (Cloudflare Pages Function + D1).
// GET  /api/scores  -> { scores: [{ initials, score, level }] }  (top 10)
// POST /api/scores  { initials: "ABC", score: 1234, level: 5 } -> { ok, rank, scores }

const TOP = 10;
const KEEP = 100;                  // rows kept in the table
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 5;                // submissions per IP per window
const MAX_LEVEL = 500;
const BLOCKED = new Set(['ASS', 'FUK', 'FUC', 'FCK', 'CUM', 'SEX', 'TIT', 'DIK', 'DIC', 'COK', 'KKK', 'NIG', 'FAG', 'JIZ', 'GAY', 'CNT', 'WTF', 'SHT', 'POO', 'PEE', 'NAZ', 'HOE', 'XXX']);

// Highest score the game can award by the end of `level` levels:
// each cleared level n is worth 100*n plus at most a 500 landing bonus.
function maxScoreFor(level) {
  return 100 * level * (level + 1) / 2 + 500 * level;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function topScores(db) {
  const { results } = await db
    .prepare('SELECT initials, score, level FROM scores ORDER BY score DESC, created_at ASC LIMIT ?')
    .bind(TOP)
    .all();
  return results;
}

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ error: 'Scoreboard not configured' }, 503);
  return json({ scores: await topScores(env.DB) });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'Scoreboard not configured' }, 503);

  // Only accept posts from this site's own pages.
  const origin = request.headers.get('Origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) {
    return json({ error: 'Bad origin' }, 403);
  }
  if (Number(request.headers.get('Content-Length') || 0) > 256) {
    return json({ error: 'Too large' }, 413);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Bad JSON' }, 400);
  }

  const initials = String(body?.initials ?? '').trim().toUpperCase();
  const score = body?.score;
  const level = body?.level;
  if (!/^[A-Z]{3}$/.test(initials)) return json({ error: 'Initials must be 3 letters' }, 400);
  if (BLOCKED.has(initials)) return json({ error: 'Pick different initials' }, 400);
  if (!Number.isInteger(level) || level < 1 || level > MAX_LEVEL) return json({ error: 'Bad level' }, 400);
  if (!Number.isInteger(score) || score <= 0 || score > maxScoreFor(level - 1) || score % 10 !== 0) {
    return json({ error: 'Bad score' }, 400);
  }

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const ipHash = await sha256(`bikesanity:${ip}`);
  const now = Date.now();
  const recent = await env.DB
    .prepare('SELECT COUNT(*) AS n FROM submissions WHERE ip_hash = ? AND created_at > ?')
    .bind(ipHash, now - RATE_WINDOW_MS)
    .first();
  if ((recent?.n ?? 0) >= RATE_MAX) return json({ error: 'Too many scores, try again later' }, 429);

  await env.DB.batch([
    env.DB.prepare('INSERT INTO submissions (ip_hash, created_at) VALUES (?, ?)').bind(ipHash, now),
    env.DB.prepare('DELETE FROM submissions WHERE created_at < ?').bind(now - 24 * 60 * 60 * 1000),
    env.DB.prepare('INSERT INTO scores (initials, score, level, created_at) VALUES (?, ?, ?, ?)').bind(initials, score, level, now),
    env.DB.prepare('DELETE FROM scores WHERE id NOT IN (SELECT id FROM scores ORDER BY score DESC, created_at ASC LIMIT ?)').bind(KEEP),
  ]);

  const above = await env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE score > ?').bind(score).first();
  return json({ ok: true, rank: (above?.n ?? 0) + 1, scores: await topScores(env.DB) });
}
