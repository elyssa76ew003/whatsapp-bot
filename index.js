const { default: makeWASocket, DisconnectReason, useMultiFileAuthState } = require('@whiskeysockets/baileys');
const { GoogleGenerativeAI } = require('@google/generative-ai');

// ========== عدل هنا ==========
const GEMINI_KEY = 'AIzaSyAjwEGLOlmT4kD21EkaxpJom5ZdWEwDKZs';
const PHONE_NUMBER = '48699548687'; // رقمك بكود مصر من غير + ومن غير صفر. مثال: 201012345678
// ===========================

const genAI = new GoogleGenerativeAI(GEMINI_KEY);
const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

async function connectToWhatsApp() {
    const { state, saveCreds } = await useMultiFileAuthState('./auth_info_baileys');

    const sock = makeWASocket({
        auth: state,
        printQRInTerminal: false, // قفلنا QR عشان عايزين كود بس
        markOnlineOnConnect: false,
        browser: ['Railway Bot', 'Chrome', '1.0.0']
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect } = update;

        if (connection === 'close') {
            const shouldReconnect = lastDisconnect.error?.output?.statusCode!== DisconnectReason.loggedOut;
            console.log('الاتصال قفل، هعيد الاتصال:', shouldReconnect);
            if (shouldReconnect) connectToWhatsApp();
        }
        else if (connection === 'open') {
            console.log('✅ البوت اشتغل بنجاح');
        }
    });

    // الجزء ده بيطلب كود الاقتران اول مرة بس
    if (!state.creds.registered) {
        await new Promise(resolve => setTimeout(resolve, 3000));
        try {
            let code = await sock.requestPairingCode(PHONE_NUMBER);
            code = code.match(/.{1,4}/g).join('-'); // بيحول الكود لشكل XXXX-XXXX
            console.log('🔑 كود الاقتران بتاعك: ' + code);
            console.log('ادخل الكود ده في واتساب > الاجهزة المرتبطة > ربط برقم الهاتف');
        } catch (err) {
            console.log('ايرور في طلب الكود:', err);
        }
    }

    sock.ev.on('messages.upsert', async (m) => {
        const msg = m.messages[0];
        if (!msg.message || msg.key.fromMe) return;

        const text = msg.message.conversation || msg.message.extendedTextMessage?.text;
        if (!text) return;

        try {
            const result = await model.generateContent(text);
            const reply = result.response.text();
            await sock.sendMessage(msg.key.remoteJid, { text: reply });
        } catch (err) {
            console.log('ايرور Gemini:', err);
        }
    });
}

connectToWhatsApp();
