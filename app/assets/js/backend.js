/**
 * Fishcraft backend (Supabase REST) — ใช้ร่วมกับเว็บแอดมิน
 *
 * ใช้ publishable/anon key เท่านั้น (ห้ามใส่ service_role ใน launcher)
 * สิทธิ์จริงถูกควบคุมด้วย RLS ใน supabase/setup.sql
 */
const got = require('got')

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ||
    'https://lgyhyymvetgiazmnevjx.supabase.co').replace(/\/+$/, '')
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    'sb_publishable_6Boov6kmuEO-2MS8Dy1wMw_rBPL3Iso'

exports.SUPABASE_URL = SUPABASE_URL
exports.SUPABASE_KEY = SUPABASE_KEY

const SETTINGS_TTL = 30 * 1000
let settingsCache = { at: 0, value: null }

function headers() {
    return {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        Accept: 'application/json'
    }
}

exports.get = async function(path) {
    const res = await got.get(`${SUPABASE_URL}${path}`, {
        responseType: 'json',
        timeout: { request: 10000 },
        headers: headers()
    })
    return res.body
}

exports.rpc = async function(name, args) {
    const res = await got.post(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
        responseType: 'json',
        timeout: { request: 10000 },
        headers: headers(),
        json: args || {}
    })
    return res.body
}

/**
 * ค่าตั้งค่าจากเว็บ (server_settings แถว id=1)
 * @param {boolean} force ข้ามแคช 30 วินาที (ใช้ตอนกดเริ่มเกม)
 * @returns {Promise<Object|null>} null ถ้าดึงไม่ได้
 */
exports.getServerSettings = async function(force = false) {
    const now = Date.now()
    if(!force && settingsCache.value && now - settingsCache.at < SETTINGS_TTL) {
        return settingsCache.value
    }
    try {
        const rows = await exports.get('/rest/v1/server_settings?select=*&id=eq.1&limit=1')
        const value = Array.isArray(rows) && rows[0] ? rows[0] : {}
        settingsCache = { at: now, value }
        return value
    } catch(err) {
        // ถ้าเคยดึงสำเร็จแล้ว ใช้ค่าเก่าต่อ ดีกว่าไม่มีอะไรเลย
        return settingsCache.value
    }
}

/**
 * ถามว่าชื่อ Minecraft นี้อยู่ใน whitelist ไหม และมียศอะไร
 * ใช้ฟังก์ชัน check_whitelist (ดู setup.sql) ถ้าไม่มีให้ถอยไปอ่านตารางแบบเดิม
 *
 * @returns {Promise<{allowed: boolean, role: string}>} throw ถ้าติดต่อไม่ได้
 */
exports.checkWhitelist = async function(username) {
    try {
        const body = await exports.rpc('check_whitelist', { p_username: username })
        if(body && typeof body.allowed === 'boolean') {
            return { allowed: body.allowed, role: normalizeRole(body.role) }
        }
    } catch(err) {
        const status = err && err.response && err.response.statusCode
        // 404 = ยังไม่ได้รัน setup.sql ; อย่างอื่น (เช่น ไม่มีเน็ต) ให้ throw ต่อ
        if(status !== 404) throw err
    }

    const query = new URLSearchParams({
        select: 'id,mc_username',
        mc_username: `eq.${username}`,
        limit: '1'
    })
    const rows = await exports.get(`/rest/v1/whitelist?${query.toString()}`)
    return { allowed: Array.isArray(rows) && rows.length > 0, role: 'player' }
}

function normalizeRole(role) {
    return ['admin', 'moderator'].includes(role) ? role : 'player'
}
exports.normalizeRole = normalizeRole

exports.isStaff = role => role === 'admin' || role === 'moderator'
exports.isAdmin = role => role === 'admin'
