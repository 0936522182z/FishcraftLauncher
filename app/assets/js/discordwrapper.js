const RPC = require('discord-rpc');
const clientId = '1578490407954948228';

RPC.register(clientId);
const rpc = new RPC.Client({ transport: 'ipc' });

rpc.on('ready', () => {
    console.log('✨ [Discord RPC] เชื่อมต่อสำเร็จและพร้อมใช้งานแล้ว!');

    rpc.setActivity({
        details: '🔥 Fishcraft Roleplay',
        state: '💊 เธอเล่นยาหรือเธอเล่นใจ ?',
        largeImageKey: 'logo_large',     
        largeImageText: '⚡ Fishcraft RP Official',
        smallImageKey: 'online_icon',     
        smallImageText: '🟢 สถานะ: กำลังใช้งาน',
        startTimestamp: Date.now(),      
        instance: false,
    });
});

rpc.login({ clientId }).catch(err => {
    console.error('❌ [Discord RPC Error] ไม่สามารถเชื่อมต่อได้:', err);
});