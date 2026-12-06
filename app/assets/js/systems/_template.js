/**
 * แม่แบบสำหรับเพิ่มระบบใหม่ — คัดลอกไฟล์นี้ตั้งชื่ออะไรก็ได้ (ไม่ขึ้นต้นด้วย _) แล้วแก้
 * launcher จะโหลดให้อัตโนมัติ ไม่ต้องแก้ไฟล์อื่น  (ดูรายละเอียดใน docs/systems.md)
 *
 * ตัวอย่างนี้: บล็อกผู้เล่นที่ไม่ใช่ admin ไม่ให้เริ่มเกม เมื่อเปิดสวิตช์ "my_flag" บน server_settings
 * (ถ้าจะเพิ่มคอลัมน์ใหม่: alter table public.server_settings add column my_flag boolean default false;
 *  แล้วเพิ่มช่องกรอกในเว็บ index.html ตรง saveSettings/loadSettings)
 */
const Systems = require('../systemmanager')

module.exports = {
    id: 'my-system',

    // เรียกทุกครั้งที่ดึงค่าใหม่ (ตอนเปิด, ทุก 2 นาที, ตอนเปลี่ยนบัญชี, ตอนกดเริ่มเกม)
    onUpdate(state, ui) {
        const on = state.settings && state.settings.my_flag
        ui.setBanner('my-system', on ? { level: 'warn', text: 'ข้อความที่อยากให้ขึ้นบนแถบ' } : null)
    },

    // เรียกก่อนเริ่มเกม  คืน { allow: false, title, message } เพื่อบล็อก (message เป็น HTML ให้ escape ก่อนเสมอ)
    beforeLaunch(state) {
        if(state.settings && state.settings.my_flag && !Systems.isAdmin(state.player && state.player.role)) {
            return { allow: false, title: 'ปิดชั่วคราว', message: Systems.escapeHtml('เฉพาะแอดมินเท่านั้น') }
        }
    }
}
