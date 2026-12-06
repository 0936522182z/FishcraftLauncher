/**
 * ระบบยศ — อ่านยศจาก whitelist.role (ตั้งได้บนเว็บ แท็บ Whitelist)
 *  - แสดง badge ADMIN / MOD ข้างชื่อผู้เล่น
 *  - เฉพาะ admin: ขึ้นปุ่ม "Admin" เปิดหน้าเว็บแอดมิน (URL ถูกบันทึกอัตโนมัติจากเว็บตอนกดบันทึกตั้งค่า)
 * ผู้เล่นทั่วไปไม่เห็นทั้งสองอย่าง
 */
const Systems = require('../systemmanager')

module.exports = {
    id: 'rank',

    onUpdate(state, ui) {
        const player = state.player
        const role = player && player.whitelisted ? player.role : null
        ui.setRank(Systems.isStaff(role) ? role : null)

        const url = role === 'admin' && state.settings ? Systems.safeUrl(state.settings.admin_panel_url) : null
        ui.setAdminButton(url)
    }
}
