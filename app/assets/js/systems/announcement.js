/**
 * ระบบประกาศ — ข้อความที่แอดมินพิมพ์บนเว็บ (ตั้งค่าเซิร์ฟเวอร์ → ประกาศใน Launcher)
 * จะขึ้นเป็นแถบสีฟ้าใต้ top bar ของ launcher ทุกคนเห็น
 */
module.exports = {
    id: 'announcement',

    onUpdate(state, ui) {
        const s = state.settings
        const text = s && s.announcement_enabled ? String(s.announcement_text || '').trim() : ''
        ui.setBanner('announcement', text ? { level: 'info', text } : null)
    }
}
