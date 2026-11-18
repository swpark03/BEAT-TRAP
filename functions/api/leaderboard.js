const PROOF_SALT = 0x5a3c9e11;

function computeRunProof(playerId, score, maxCombo, hits) {
    let h = PROOF_SALT ^ (score * 2654435761) ^ (maxCombo * 2246822519) ^ (hits * 3266489917);
    const idStr = String(playerId || '');
    for (let i = 0; i < idStr.length; i++) {
        h = (Math.imul(h ^ idStr.charCodeAt(i), 16777619)) >>> 0;
    }
    return (h >>> 0).toString(36);
}

function jsonResponse(payload, status = 200) {
    return new Response(JSON.stringify(payload), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
        },
    });
}

async function ensureSchema(db) {
    await db
        .prepare(
            'CREATE TABLE IF NOT EXISTS scores (player_id TEXT PRIMARY KEY, nickname TEXT NOT NULL, score INTEGER NOT NULL, max_combo INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)'
        )
        .run();
    await db
        .prepare('CREATE INDEX IF NOT EXISTS idx_scores_rank ON scores (score DESC, max_combo DESC, updated_at ASC)')
        .run();
}

async function getRankStats(db, targetScore, playerId) {
    const totalRow = await db.prepare('SELECT COUNT(*) AS cnt FROM scores').first();
    const totalPlayers = Number(totalRow?.cnt || 0);

    let effectiveScore = Math.max(0, Math.floor(Number(targetScore) || 0));
    if (playerId) {
        const meRow = await db.prepare('SELECT score FROM scores WHERE player_id = ?').bind(playerId).first();
        if (meRow && Number(meRow.score) > effectiveScore) {
            effectiveScore = Number(meRow.score);
        }
    }

    const higherRow = await db
        .prepare('SELECT COUNT(*) AS cnt FROM scores WHERE score > ?')
        .bind(effectiveScore)
        .first();
    const higherCount = Number(higherRow?.cnt || 0);
    const rank = higherCount + 1;

    const denom = Math.max(1, totalPlayers + (playerId ? 0 : 1));
    const topPercent =
        totalPlayers <= 1 && rank === 1
            ? 1.0
            : Math.min(100, Math.max(0.1, Number(((rank / denom) * 100).toFixed(1))));

    const { results } = await db
        .prepare(
            'SELECT player_id, nickname, score, max_combo, updated_at FROM scores ORDER BY score DESC, max_combo DESC, updated_at ASC LIMIT 20'
        )
        .all();

    return {
        total_players: totalPlayers,
        rank,
        top_percent: topPercent,
        effective_score: effectiveScore,
        top: (results || []).map((row, idx) => ({
            rank: idx + 1,
            nickname: row.nickname,
            score: Number(row.score),
            max_combo: Number(row.max_combo),
            is_me: Boolean(playerId && row.player_id === playerId),
        })),
    };
}

export async function onRequestGet(context) {
    const { request, env } = context;
    if (!env || !env.DB) {
        return jsonResponse({ ok: false, configured: false, top: [] });
    }

    try {
        await ensureSchema(env.DB);
        const url = new URL(request.url);
        const score = Number(url.searchParams.get('score') || 0);
        const playerId = (url.searchParams.get('player_id') || '').slice(0, 64);
        const stats = await getRankStats(env.DB, score, playerId);
        return jsonResponse({ ok: true, configured: true, ...stats });
    } catch (err) {
        return jsonResponse({ ok: false, configured: true, error: 'DB_ERROR', top: [] }, 500);
    }
}

export async function onRequestPost(context) {
    const { request, env } = context;
    if (!env || !env.DB) {
        return jsonResponse({ ok: false, configured: false, top: [] });
    }

    try {
        await ensureSchema(env.DB);
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') {
            return jsonResponse({ ok: false, error: 'INVALID_BODY' }, 400);
        }

        const playerId = String(body.player_id || '').trim().slice(0, 64);
        const rawName = String(body.nickname || '').replace(/[\r\n\t<>]/g, '').trim();
        const nickname = rawName.slice(0, 10);
        const score = Math.floor(Number(body.score) || 0);
        const maxCombo = Math.floor(Number(body.max_combo) || 0);
        const hits = Math.floor(Number(body.hits) || 0);
        const durationMs = Math.floor(Number(body.duration_ms) || 0);
        const sig = String(body.sig || '');

        if (!playerId || playerId.length < 6 || !nickname) {
            return jsonResponse({ ok: false, error: 'INVALID_PLAYER_OR_NAME' }, 400);
        }
        if (score < 0 || score > 5000 || maxCombo < 0 || maxCombo > 2000 || hits < 0 || hits > 2500) {
            return jsonResponse({ ok: false, error: 'OUT_OF_RANGE' }, 400);
        }
        if (sig !== computeRunProof(playerId, score, maxCombo, hits)) {
            return jsonResponse({ ok: false, error: 'INVALID_PROOF' }, 403);
        }
        if (score > 10 && durationMs < Math.max(1500, hits * 95)) {
            return jsonResponse({ ok: false, error: 'IMPLAUSIBLE_DURATION' }, 403);
        }

        const now = Date.now();
        await env.DB.prepare(
            `INSERT INTO scores (player_id, nickname, score, max_combo, updated_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(player_id) DO UPDATE SET
               nickname = excluded.nickname,
               score = CASE WHEN excluded.score > scores.score THEN excluded.score ELSE scores.score END,
               max_combo = CASE WHEN excluded.score >= scores.score THEN MAX(scores.max_combo, excluded.max_combo) ELSE scores.max_combo END,
               updated_at = CASE WHEN excluded.score > scores.score THEN excluded.updated_at ELSE scores.updated_at END`
        )
            .bind(playerId, nickname, score, maxCombo, now)
            .run();

        const stats = await getRankStats(env.DB, score, playerId);
        return jsonResponse({ ok: true, configured: true, ...stats });
    } catch (err) {
        return jsonResponse({ ok: false, configured: true, error: 'SERVER_ERROR', top: [] }, 500);
    }
}
