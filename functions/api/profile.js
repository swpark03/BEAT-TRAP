const PROFILE_SALT = 0x5a3c9e11;
const DEFAULT_OWNED = ['bg_classic', 'key_classic', 'snd_classic'];
const ALLOWED_BG = new Set(['bg_classic', 'bg_synth', 'bg_gold']);
const ALLOWED_KEY = new Set(['key_classic', 'key_crystal', 'key_mecha']);
const ALLOWED_SND = new Set(['snd_classic', 'snd_chiptune', 'snd_club']);

function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    }
    return h >>> 0;
}

function computeProfileProof(playerId, coins, eqBg, eqKey, eqSnd) {
    const raw = `${playerId}|${coins}|${eqBg}|${eqKey}|${eqSnd}`;
    const h = (PROFILE_SALT ^ hashString(raw)) >>> 0;
    return h.toString(36);
}

function generateSyncCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = 'BT-';
    for (let i = 0; i < 6; i++) {
        out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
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

async function ensureProfileSchema(db) {
    await db
        .prepare(
            `CREATE TABLE IF NOT EXISTS profiles (
                player_id TEXT PRIMARY KEY,
                sync_code TEXT UNIQUE NOT NULL,
                coins INTEGER NOT NULL DEFAULT 0,
                owned_skins TEXT NOT NULL,
                equipped_bg TEXT NOT NULL DEFAULT 'bg_classic',
                equipped_key TEXT NOT NULL DEFAULT 'key_classic',
                equipped_snd TEXT NOT NULL DEFAULT 'snd_classic',
                updated_at INTEGER NOT NULL
            )`
        )
        .run();
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_profiles_sync ON profiles (sync_code)').run();
}

function normalizeOwned(raw) {
    let arr = DEFAULT_OWNED.slice();
    try {
        const parsed = Array.isArray(raw) ? raw : JSON.parse(String(raw || '[]'));
        if (Array.isArray(parsed)) {
            for (const item of parsed) {
                const id = String(item || '').slice(0, 32);
                if ((ALLOWED_BG.has(id) || ALLOWED_KEY.has(id) || ALLOWED_SND.has(id)) && !arr.includes(id)) {
                    arr.push(id);
                }
            }
        }
    } catch (_) {}
    return arr;
}

function formatProfile(row) {
    return {
        player_id: row.player_id,
        sync_code: row.sync_code,
        coins: Math.max(0, Math.floor(Number(row.coins) || 0)),
        owned_skins: normalizeOwned(row.owned_skins),
        equipped_bg: ALLOWED_BG.has(row.equipped_bg) ? row.equipped_bg : 'bg_classic',
        equipped_key: ALLOWED_KEY.has(row.equipped_key) ? row.equipped_key : 'key_classic',
        equipped_snd: ALLOWED_SND.has(row.equipped_snd) ? row.equipped_snd : 'snd_classic',
    };
}

export async function onRequestGet(context) {
    const { request, env } = context;
    if (!env || !env.DB) {
        return jsonResponse({ ok: false, configured: false });
    }

    try {
        await ensureProfileSchema(env.DB);
        const url = new URL(request.url);
        const syncCode = (url.searchParams.get('sync_code') || '').trim().toUpperCase().slice(0, 16);
        const playerId = (url.searchParams.get('player_id') || '').trim().slice(0, 64);

        if (syncCode) {
            const row = await env.DB.prepare('SELECT * FROM profiles WHERE sync_code = ?').bind(syncCode).first();
            if (!row) {
                return jsonResponse({ ok: false, configured: true, error: 'NOT_FOUND' }, 404);
            }
            return jsonResponse({ ok: true, configured: true, profile: formatProfile(row) });
        }

        if (!playerId || playerId.length < 6) {
            return jsonResponse({ ok: false, configured: true, error: 'INVALID_PLAYER' }, 400);
        }

        let row = await env.DB.prepare('SELECT * FROM profiles WHERE player_id = ?').bind(playerId).first();
        if (!row) {
            let code = generateSyncCode();
            for (let t = 0; t < 4; t++) {
                const dup = await env.DB.prepare('SELECT player_id FROM profiles WHERE sync_code = ?').bind(code).first();
                if (!dup) break;
                code = generateSyncCode();
            }
            const now = Date.now();
            await env.DB.prepare(
                `INSERT INTO profiles (player_id, sync_code, coins, owned_skins, equipped_bg, equipped_key, equipped_snd, updated_at)
                 VALUES (?, ?, 0, ?, 'bg_classic', 'key_classic', 'snd_classic', ?)`
            )
                .bind(playerId, code, JSON.stringify(DEFAULT_OWNED), now)
                .run();
            row = await env.DB.prepare('SELECT * FROM profiles WHERE player_id = ?').bind(playerId).first();
        }

        return jsonResponse({ ok: true, configured: true, profile: formatProfile(row) });
    } catch (err) {
        return jsonResponse({ ok: false, configured: true, error: 'DB_ERROR' }, 500);
    }
}

export async function onRequestPost(context) {
    const { request, env } = context;
    if (!env || !env.DB) {
        return jsonResponse({ ok: false, configured: false });
    }

    try {
        await ensureProfileSchema(env.DB);
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') {
            return jsonResponse({ ok: false, configured: true, error: 'INVALID_BODY' }, 400);
        }

        const playerId = String(body.player_id || '').trim().slice(0, 64);
        const coins = Math.max(0, Math.min(999999, Math.floor(Number(body.coins) || 0)));
        const eqBg = ALLOWED_BG.has(body.equipped_bg) ? body.equipped_bg : 'bg_classic';
        const eqKey = ALLOWED_KEY.has(body.equipped_key) ? body.equipped_key : 'key_classic';
        const eqSnd = ALLOWED_SND.has(body.equipped_snd) ? body.equipped_snd : 'snd_classic';
        const owned = normalizeOwned(body.owned_skins);
        const sig = String(body.sig || '');

        if (!playerId || playerId.length < 6) {
            return jsonResponse({ ok: false, configured: true, error: 'INVALID_PLAYER' }, 400);
        }
        if (sig !== computeProfileProof(playerId, coins, eqBg, eqKey, eqSnd)) {
            return jsonResponse({ ok: false, configured: true, error: 'INVALID_PROOF' }, 403);
        }

        let existing = await env.DB.prepare('SELECT sync_code FROM profiles WHERE player_id = ?').bind(playerId).first();
        let syncCode = existing ? existing.sync_code : generateSyncCode();
        if (!existing) {
            for (let t = 0; t < 4; t++) {
                const dup = await env.DB.prepare('SELECT player_id FROM profiles WHERE sync_code = ?').bind(syncCode).first();
                if (!dup) break;
                syncCode = generateSyncCode();
            }
        }

        const now = Date.now();
        await env.DB.prepare(
            `INSERT INTO profiles (player_id, sync_code, coins, owned_skins, equipped_bg, equipped_key, equipped_snd, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(player_id) DO UPDATE SET
               coins = excluded.coins,
               owned_skins = excluded.owned_skins,
               equipped_bg = excluded.equipped_bg,
               equipped_key = excluded.equipped_key,
               equipped_snd = excluded.equipped_snd,
               updated_at = excluded.updated_at`
        )
            .bind(playerId, syncCode, coins, JSON.stringify(owned), eqBg, eqKey, eqSnd, now)
            .run();

        const updated = await env.DB.prepare('SELECT * FROM profiles WHERE player_id = ?').bind(playerId).first();
        return jsonResponse({ ok: true, configured: true, profile: formatProfile(updated) });
    } catch (err) {
        return jsonResponse({ ok: false, configured: true, error: 'SERVER_ERROR' }, 500);
    }
}
