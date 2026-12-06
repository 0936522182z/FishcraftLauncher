/**
 * ระบบปิดปรับปรุง (Maintenance)
 * เปิด/ปิดได้จากเว็บแอดมิน (ตั้งค่าเซิร์ฟเวอร์ → สถานะปิดปรับปรุง)
 *  - ผู้เล่นทั่วไป: เห็นแถบแจ้งเตือนสีแดง และกดเริ่มเกมไม่ได้
 *  - ยศ moderator / admin: ผ่านได้ (เห็นแถบสีเหลืองเตือนว่ากำลังปิดปรับปรุงอยู่)
 */
const Systems = require('../systemmanager')

module.exports = {
    id: 'maintenance',

    onUpdate(state, ui) {
        const s = state.settings
        if(!s || !s.maintenance_mode) {
            ui.setBanner('maintenance', null)
            return
        }
        const staff = Systems.isStaff(state.player && state.player.role)
        const message = (s.maintenance_message || '').trim()
        ui.setBanner('maintenance', staff
            ? { level: 'warn', text: Systems.t('systems.maintenanceBannerStaff', null, 'Maintenance mode is ON — staff can still launch.') }
            : { level: 'danger', text: message || Systems.t('systems.maintenanceDefault', null, 'The server is under maintenance.') })
    },

    beforeLaunch(state) {
        const s = state.settings
        if(!s || !s.maintenance_mode) return
        if(Systems.isStaff(state.player && state.player.role)) return

        const message = (s.maintenance_message || '').trim()
        return {
            allow: false,
            title: Systems.t('systems.maintenanceTitle', null, 'Under maintenance'),
            message: Systems.escapeHtml(message || Systems.t('systems.maintenanceDefault', null, 'The server is under maintenance. Please try again later.'))
        }
    }
}
