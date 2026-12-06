วางไฟล์ในโฟลเดอร์ app/ ทับโปรเจกต์เดิมตามตำแหน่งเดียวกัน (ไม่ต้องแตะอย่างอื่น)
แล้วรัน: npm start   (ถ้าเคย npm install แล้วไม่ต้องติดตั้งใหม่)

ไฟล์ใหม่ (ไม่มีของเดิม):
  app/assets/css/theme.css
  app/assets/dev_distribution_stub.json

ไฟล์ที่แก้ของเดิม:
  app/app.ejs                          (เพิ่มบรรทัดเรียก theme.css)
  app/landing.ejs                      (โครงหน้าหลักใหม่)
  app/assets/js/scripts/landing.js     (โค้ดฝั่งหน้าหลัก)
  app/assets/js/distromanager.js       (สวิตช์ BYPASS_REMOTE_DISTRO)
  app/assets/js/preloader.js           (แก้อาการหมุนค้าง)
  app/assets/lang/en_US.toml           (ข้อความใหม่)
  app/assets/lang/th_TH.toml           (ข้อความใหม่)

ถ้าเคยแก้ไฟล์เหล่านี้ไว้เอง ให้เปิด changes.diff ดูว่าผมเปลี่ยนตรงไหน
(บรรทัดที่ขึ้นต้นด้วย + คือเพิ่ม, - คือลบ) แล้วค่อยผสมเข้าไฟล์ของคุณ


=====================================================================
อัปเดต: เชื่อมเว็บแอดมิน (index.html) กับ Launcher + ระบบยศ/ระบบเสริม
=====================================================================
ลำดับติดตั้ง
  1. Supabase -> SQL Editor -> รันไฟล์ supabase/setup.sql  (ทำตามขั้นตอนสร้างแอดมินคนแรกท้ายไฟล์)
  2. วาง index.html ใหม่ขึ้นเว็บ แล้วล็อกอินด้วยบัญชีแอดมิน -> ตั้งค่าเซิร์ฟเวอร์ -> กด "บันทึกระบบของ Launcher" 1 ครั้ง
  3. npm start (หรือ npm run dist:win) สำหรับ Launcher

ไฟล์ใหม่ใน Launcher
  app/assets/js/backend.js            ตัวคุย Supabase กลาง (ตั้งค่า + whitelist/ยศ)
  app/assets/js/systemmanager.js      ตัวโหลดระบบเสริม
  app/assets/js/systems/*.js          maintenance, announcement, updatecheck, rank (+ _template.js)
  supabase/setup.sql                  ตาราง/สิทธิ์ (RLS) ที่เว็บและ Launcher ใช้ร่วมกัน
  docs/systems.md                     วิธีเพิ่มระบบใหม่

ไฟล์ที่แก้
  app/landing.ejs, app/assets/js/scripts/landing.js, app/assets/js/whitelistmanager.js,
  app/assets/css/theme.css, app/assets/lang/th_TH.toml, app/assets/lang/en_US.toml
