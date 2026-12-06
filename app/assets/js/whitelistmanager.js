const { LoggerUtil } = require('helios-core')
const ConfigManager = require('./configmanager')
const Backend = require('./backend')

const logger = LoggerUtil.getLogger('WhitelistManager')

/**
 * ตรวจบัญชี Minecraft ที่เลือกอยู่กับ whitelist บน Supabase
 *
 * ผลลัพธ์มี role (player | moderator | admin) เพิ่มมาด้วย
 * ถ้าแอดมินปิด "บังคับตรวจสอบ Whitelist" บนเว็บ (server_settings.enforce_whitelist = false)
 * บัญชีที่ไม่อยู่ในรายชื่อก็ผ่านได้ในฐานะ player
 */
exports.checkSelectedAccount = async function() {
    const account = ConfigManager.getSelectedAccount()

    if(account == null || typeof account.displayName !== 'string' || !account.displayName.trim()) {
        return { allowed: false, reason: 'NO_ACCOUNT' }
    }

    const minecraftUsername = account.displayName.trim()

    // ถ้าอ่านค่าตั้งค่าไม่ได้ ให้ถือว่าบังคับ (ปลอดภัยไว้ก่อน)
    const settings = await Backend.getServerSettings(true)
    const enforce = !(settings && settings.enforce_whitelist === false)

    try {
        const result = await Backend.checkWhitelist(minecraftUsername)

        if(result.allowed) {
            logger.info(`Whitelist passed for ${minecraftUsername} (${result.role})`)
            return { allowed: true, username: minecraftUsername, role: result.role }
        }

        if(!enforce) {
            logger.info(`Whitelist not enforced, letting ${minecraftUsername} in`)
            return { allowed: true, username: minecraftUsername, role: 'player', bypassed: true }
        }

        logger.warn(`Whitelist denied for ${minecraftUsername}`)
        return { allowed: false, username: minecraftUsername, reason: 'NOT_WHITELISTED' }
    } catch(error) {
        logger.error('Whitelist request failed:', error?.message || error)
        if(!enforce) {
            return { allowed: true, username: minecraftUsername, role: 'player', bypassed: true }
        }
        return { allowed: false, username: minecraftUsername, reason: 'NETWORK_ERROR', error }
    }
}

/**
 * ดูยศของบัญชีที่เลือกอยู่แบบเงียบ ๆ (ใช้แสดง badge) — ไม่ throw
 * @returns {Promise<{username: string, whitelisted: boolean, role: string}|null>}
 */
exports.lookupSelectedAccountRole = async function() {
    const account = ConfigManager.getSelectedAccount()
    if(account == null || typeof account.displayName !== 'string' || !account.displayName.trim()) {
        return null
    }
    const username = account.displayName.trim()
    try {
        const result = await Backend.checkWhitelist(username)
        return { username, whitelisted: result.allowed, role: result.allowed ? result.role : 'player' }
    } catch(err) {
        return { username, whitelisted: false, role: 'player', error: true }
    }
}
