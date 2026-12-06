/**
 * ระบบบังคับอัปเดต Launcher
 * ตั้ง "เวอร์ชัน Launcher ขั้นต่ำ" (+ ลิงก์ดาวน์โหลด) บนเว็บ ถ้า launcher ของผู้เล่นเก่ากว่า
 * จะกดเริ่มเกมไม่ได้จนกว่าจะอัปเดต (ทุกยศ — เพื่อกันแอดมินใช้ตัวเก่าแล้วพัง)
 */
const semver = require('semver')
const Systems = require('../systemmanager')

function currentVersion() {
    try {
        return require('@electron/remote').app.getVersion()
    } catch(err) {
        try { return require('../../../../package.json').version } catch(e) { return null }
    }
}

function isOutdated(settings) {
    if(!settings || !settings.min_launcher_version) return false
    const min = semver.coerce(String(settings.min_launcher_version))
    const cur = semver.coerce(String(currentVersion()))
    if(!min || !cur) return false
    return semver.lt(cur, min)
}

module.exports = {
    id: 'updatecheck',

    onUpdate(state, ui) {
        if(!isOutdated(state.settings)) {
            ui.setBanner('updatecheck', null)
            return
        }
        ui.setBanner('updatecheck', {
            level: 'danger',
            text: Systems.t('systems.updateBanner', { version: state.settings.min_launcher_version }, `Please update the launcher to ${state.settings.min_launcher_version} or newer.`)
        })
    },

    beforeLaunch(state) {
        if(!isOutdated(state.settings)) return
        const url = Systems.safeUrl(state.settings.launcher_download_url)
        const link = url ? `<br><br><a href="${Systems.escapeHtml(url)}">${Systems.escapeHtml(url)}</a>` : ''
        return {
            allow: false,
            title: Systems.t('systems.updateRequiredTitle', null, 'Launcher update required'),
            message: Systems.t('systems.updateRequiredMessage', { current: currentVersion() || '?', required: state.settings.min_launcher_version }, 'Please update the launcher.') + link
        }
    }
}
