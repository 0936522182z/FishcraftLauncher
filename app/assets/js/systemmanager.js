/**
 * System Manager — ตัวโหลด "ระบบเสริม" ของ Fishcraft Launcher
 *
 * อยากเพิ่มระบบใหม่? แค่สร้างไฟล์ .js ไว้ในโฟลเดอร์ ./systems/ (ดู systems/_template.js)
 * ไม่ต้องแก้ไฟล์อื่น ตัวนี้จะโหลดให้เองตอนเปิด launcher
 *
 * แต่ละระบบเป็น object ที่มี (ทุกอย่างเป็น optional ยกเว้น id):
 *   id                      ชื่อไม่ซ้ำ
 *   onUpdate(state, ui)     ถูกเรียกทุกครั้งที่ค่าตั้งค่าจากเว็บ/ยศผู้เล่นเปลี่ยนหรือถูกดึงใหม่
 *   beforeLaunch(state)     ถูกเรียกก่อนเริ่มเกม  คืน { allow: false, title, message } เพื่อบล็อก
 *
 * state = { settings, player }
 *   settings  แถว server_settings จากเว็บ (null ถ้ายังดึงไม่ได้)
 *   player    { username, whitelisted, role }  role = player | moderator | admin  (null ถ้ายังไม่ล็อกอิน)
 */
const fs = require('fs')
const path = require('path')
const { LoggerUtil } = require('helios-core')
const Backend = require('./backend')
const WhitelistManager = require('./whitelistmanager')

const logger = LoggerUtil.getLogger('Systems')

const REFRESH_INTERVAL = 2 * 60 * 1000

const systems = []
const state = { settings: null, player: null }
exports.state = state

let started = false
let inflight = null

/* ---------------------------------------------------------------- helpers */

exports.escapeHtml = function(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
}

exports.isStaff = Backend.isStaff
exports.isAdmin = Backend.isAdmin

/** รับเฉพาะลิงก์ http(s) กันค่าแปลก ๆ จากฐานข้อมูล */
exports.safeUrl = function(value) {
    try {
        const url = new URL(String(value || '').trim())
        return (url.protocol === 'https:' || url.protocol === 'http:') ? url.toString() : null
    } catch(err) {
        return null
    }
}

/** ดึงข้อความจากไฟล์ภาษา ถ้าไม่เจอใช้ค่า fallback */
exports.t = function(key, placeholders, fallback = '') {
    try {
        const Lang = require('./langloader')
        const text = Lang.queryJS(key, placeholders)
        return typeof text === 'string' && text ? text : fallback
    } catch(err) {
        return fallback
    }
}

/* ---------------------------------------------------------------- UI API */

const hasDom = typeof document !== 'undefined'

const ui = {
    /**
     * แสดง/ซ่อนแถบข้อความใต้ top bar
     * @param {string} id คีย์ของแถบ (ใช้ id ระบบ)
     * @param {{text: string, level?: 'info'|'warn'|'danger'}|null} opts null = ซ่อน
     */
    setBanner(id, opts) {
        if(!hasDom) return
        const host = document.getElementById('systemBanners')
        if(host == null) return
        let el = host.querySelector(`[data-banner="${id}"]`)
        if(opts == null || !opts.text) {
            if(el) el.remove()
            return
        }
        if(el == null) {
            el = document.createElement('div')
            el.dataset.banner = id
            el.appendChild(document.createElement('span'))
            host.appendChild(el)
        }
        el.className = `sysBanner level-${opts.level || 'info'}`
        el.firstChild.textContent = opts.text
    },

    /** ใส่ badge ยศข้างชื่อผู้เล่น (role = null เพื่อซ่อน) */
    setRank(role) {
        if(!hasDom) return
        const el = document.getElementById('user_rank')
        if(el == null) return
        const label = role === 'admin'
            ? exports.t('systems.rankAdmin', null, 'ADMIN')
            : (role === 'moderator' ? exports.t('systems.rankModerator', null, 'MOD') : '')
        el.textContent = label
        el.className = label ? `rank-${role}` : ''
    },

    /** แสดงปุ่มเปิดหน้าเว็บแอดมิน (url = null เพื่อซ่อน) — เห็นเฉพาะแอดมิน */
    setAdminButton(url) {
        if(!hasDom) return
        const btn = document.getElementById('adminPanelBtn')
        if(btn == null) return
        btn.hidden = !url
        btn.onclick = url ? () => {
            try { require('electron').shell.openExternal(url) } catch(err) { logger.warn(err) }
        } : null
    }
}
exports.ui = ui

/* ---------------------------------------------------------------- loading */

function loadSystems() {
    const dir = path.join(__dirname, 'systems')
    let files = []
    try {
        files = fs.readdirSync(dir)
    } catch(err) {
        logger.warn('No systems directory found.', err?.message)
        return
    }
    files.filter(f => f.endsWith('.js') && !f.startsWith('_')).sort().forEach(file => {
        try {
            const sys = require(path.join(dir, file))
            if(!sys || typeof sys.id !== 'string') {
                logger.warn(`System ${file} skipped: missing "id".`)
                return
            }
            if(systems.some(s => s.id === sys.id)) {
                logger.warn(`System ${file} skipped: duplicate id "${sys.id}".`)
                return
            }
            systems.push(sys)
            logger.info(`System loaded: ${sys.id}`)
        } catch(err) {
            logger.error(`System ${file} failed to load.`, err)
        }
    })
}
exports.list = () => systems.map(s => s.id)

function notify() {
    for(const sys of systems) {
        if(typeof sys.onUpdate !== 'function') continue
        try {
            sys.onUpdate(state, ui)
        } catch(err) {
            logger.error(`System "${sys.id}" onUpdate failed.`, err)
        }
    }
}

/* ---------------------------------------------------------------- refresh */

/**
 * ดึงค่าตั้งค่าจากเว็บ + ยศผู้เล่น แล้วแจ้งทุกระบบ
 *
 * @param {{force?: boolean, whitelist?: Object}} [opts]
 *   force      ข้ามแคช
 *   whitelist  ผลจาก WhitelistManager.checkSelectedAccount() (ไม่ต้องถามซ้ำ)
 */
exports.refresh = function(opts = {}) {
    if(inflight && !opts.force && !opts.whitelist) return inflight

    const run = (async () => {
        const settings = await Backend.getServerSettings(!!opts.force)
        if(settings) state.settings = settings

        if(opts.whitelist && opts.whitelist.allowed) {
            state.player = {
                username: opts.whitelist.username,
                whitelisted: !opts.whitelist.bypassed,
                role: opts.whitelist.role || 'player'
            }
        } else {
            const found = await WhitelistManager.lookupSelectedAccountRole()
            if(found && found.error && state.player && state.player.username === found.username) {
                // เน็ตสะดุด: คงยศเดิมไว้ก่อน
            } else {
                state.player = found
            }
        }
        notify()
    })().catch(err => {
        logger.warn('Refresh failed.', err?.message || err)
    }).finally(() => {
        if(inflight === run) inflight = null
    })

    inflight = run
    return run
}

/** เรียกตอนเปลี่ยนบัญชี Minecraft */
exports.setAccount = function(authUser) {
    state.player = null
    ui.setRank(null)
    ui.setAdminButton(null)
    if(started) exports.refresh({ force: true })
}

/**
 * ถามทุกระบบก่อนเริ่มเกม
 * @returns {Promise<{allow: true}|{allow: false, title: string, message: string}>}
 */
exports.beforeLaunch = async function(opts = {}) {
    await exports.refresh({ force: true, whitelist: opts.whitelist })
    for(const sys of systems) {
        if(typeof sys.beforeLaunch !== 'function') continue
        try {
            const result = await sys.beforeLaunch(state)
            if(result && result.allow === false) {
                logger.warn(`Launch blocked by system "${sys.id}".`)
                return {
                    allow: false,
                    title: result.title || exports.t('systems.blockedTitle', null, 'Cannot launch'),
                    message: result.message || ''
                }
            }
        } catch(err) {
            logger.error(`System "${sys.id}" beforeLaunch failed.`, err)
        }
    }
    return { allow: true }
}

exports.start = function() {
    if(started) return
    started = true
    loadSystems()
    exports.refresh({ force: true })
    setInterval(() => exports.refresh({ force: true }), REFRESH_INTERVAL)
}
