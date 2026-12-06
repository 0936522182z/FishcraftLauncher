# ระบบเสริมของ Launcher (Systems)

Launcher โหลดทุกไฟล์ `.js` ในโฟลเดอร์ `app/assets/js/systems/` ให้อัตโนมัติ (ยกเว้นไฟล์ที่ขึ้นต้นด้วย `_`)
**เพิ่มระบบใหม่ = เพิ่มไฟล์เดียว ไม่ต้องแก้ไฟล์อื่น**

| ไฟล์ | ทำอะไร | ควบคุมจากเว็บตรงไหน |
|---|---|---|
| `maintenance.js` | ปิดปรับปรุง: ผู้เล่นทั่วไปกดเริ่มเกมไม่ได้, Mod/Admin ผ่าน | ตั้งค่าเซิร์ฟเวอร์ → ระบบปิดปรับปรุง |
| `announcement.js` | แถบประกาศใต้เมนูบน | ตั้งค่าเซิร์ฟเวอร์ → ประกาศใน Launcher |
| `updatecheck.js` | บังคับอัปเดต Launcher ตามเวอร์ชันขั้นต่ำ | ตั้งค่าเซิร์ฟเวอร์ → บังคับอัปเดต |
| `rank.js` | badge ยศ + ปุ่ม Admin (เฉพาะแอดมิน) | Whitelist → คอลัมน์ยศ |

## เขียนระบบใหม่

คัดลอก `_template.js` แล้วแก้ ระบบหนึ่งตัวคือ object:

```js
module.exports = {
    id: 'ชื่อไม่ซ้ำ',
    onUpdate(state, ui) { /* ถูกเรียกเมื่อดึงค่าใหม่ */ },
    beforeLaunch(state) { /* คืน { allow:false, title, message } เพื่อบล็อกการเริ่มเกม */ }
}
```

- `state.settings` = แถว `server_settings` จากเว็บ  (เพิ่มคอลัมน์ใหม่ใน Supabase แล้วอ่านได้ทันที)
- `state.player`   = `{ username, whitelisted, role }`  (`role` = `player` | `moderator` | `admin`)
- `ui.setBanner(id, {text, level})`, `ui.setRank(role)`, `ui.setAdminButton(url)`
- helper ใน `systemmanager`: `isStaff`, `isAdmin`, `escapeHtml`, `safeUrl`, `t(langKey)`

ค่าจากเว็บถูกดึงใหม่ตอนเปิด, ทุก 2 นาที, ตอนเปลี่ยนบัญชี และตอนกดเริ่มเกม

> หมายเหตุความปลอดภัย: ระบบเหล่านี้ทำงานฝั่งเครื่องผู้เล่น คนที่แก้ Launcher เองข้ามได้
> ถ้าต้องกันจริงจังให้บังคับที่ตัวเซิร์ฟเวอร์เกม (เช่น whitelist ของเซิร์ฟเวอร์) อีกชั้น
