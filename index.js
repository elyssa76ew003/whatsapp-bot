const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const { HttpsProxyAgent } = require('https-proxy-agent');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const fs = require('fs');

// ====== الاعدادات ======
const GEMINI_KEY = 'AIzaSyAjwEGLOlmT4kD21EkaxpJom5ZdWEwDKZs'; // مفتاح Gemini من Google AI Studio
const PHONE_NUMBER = '48699548687'; // رقمك بصيغة 20 + الرقم من غير 0 ولا +

// نقرا البروكسيات ونصلح الصيغة تلقائي
const proxies = fs.readFileSync('proxies.txt', 'utf-8')
  .split('\n')
  .map(p => {
        p = p.trim();
        if (!p || p.startsWith('#')) return null;
        // لو ناقص http:// نضيفه
        if (!p.startsWith('http://') &&!p.startsWith('socks5://') &&!p.startsWith('socks4://')) {
            p = 'http://' + p;
        }
        return p;
    })
  .filter(p => p);

const genAI = new GoogleGenerativeAI(GEMINI_KEY);
const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash" });

let currentProxyIndex = 0;

async function tryConnect() {
    if (currentProxyIndex >= proxies.length) {
        console.log('\n❌ خلصت كل البروكسيات ' + proxies.length + ' ومفيش ولا واحد اشتغل');
        process.exit(1);
    }

    const proxy = proxies[currentProxyIndex];
    const cleanProxy = proxy.split('@').pop(); // نخفي اليوزر والباسورد في اللوج
    console.log(`\n[${currentProxyIndex + 1}/${proxies.length}] بجرب البروكسي: ${cleanProxy}`);

    let timeout;
    let connected = false;

    const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');

    const agent = new HttpsProxyAgent(proxy);

    const sock = makeWASocket({
        auth: state,
        printQRInTerminal: false,
        agent: agent,
        browser: ['Ubuntu', 'Chrome', '20.0.04'],
        connectTimeoutMs: 8000, // 8 ثواني بس عشان ميتعلقش
        defaultQueryTimeoutMs: 8000,
        keepAliveIntervalMs: 30000
    });

    sock.ev.on('creds.update', saveCreds);

    // تايمر: لو البروكسي مردش في 8 ثواني نكمل للي بعده
    timeout = setTimeout(() => {
        if (!connected) {
            console.log('⏱️ البروكسي بطيء/ميت - بتخطاه...');
            try { sock.end(); } catch(e) {}
            currentProxyIndex++;
            setTimeout(tryConnect, 500); // نص ثانية ونكمل
        }
    }, 8000);

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect } = update;

        if (connection === 'open') {
            connected = true;
            clearTimeout(timeout);
            console.log('✅ اتصل بنجاح! البروكسي شغال:', cleanProxy);
            console.log('=================================');

            // لو اول مرة: يطلع كود الاقتران
            if (!fs.existsSync('./auth_info_baileys/creds.json')) {
                await new Promise(r => setTimeout(r, 2000));
                try {
                    const code = await sock.requestPairingCode(PHONE_NUMBER);
                    const formattedCode = code.match(/.{1,4}/g).join('-');
                    console.log('🔑 كود الاقتران بتاعك:', formattedCode);
                    console.log('=================================');
                    console.log('1. افتح واتساب > 3 نقط > الاجهزة المرتبطة');
                    console.log('2. ربط بجهاز > ربط برقم الهاتف');
                    console.log('3. دخل الكود:', formattedCode);
                    console.log('=================================\n');
                } catch(e) {
                    console.log('❌ فشل جلب الكود:', e.message);
                    currentProxyIndex++;
                    setTimeout(tryConnect, 1000);
                }
            } else {
                console.log('✅ البوت متصل وشغال 24 ساعة');
            }
        }

        if (connection === 'close') {
            clearTimeout(timeout);
            const statusCode = lastDisconnect?.error?.output?.statusCode;

            if (statusCode === DisconnectReason.loggedOut) {
                console.log('❌ تسجيل خروج - امسح فولدر auth_info_baileys وجرب تاني');
                process.exit(0);
            }

            if (!connected) {
                console.log(`❌ فشل الاتصال - كود: ${statusCode || 'Unknown'}`);
                currentProxyIndex++;
                setTimeout(tryConnect, 500);
            } else {
                console.log('⚠️ الاتصال قفل، بحاول اعيد الاتصال...');
                setTimeout(tryConnect, 3000);
            }
        }
    });

    sock.ev.on('messages.upsert', async m => {
        const msg = m.messages[0];
        if (!msg.message || msg.key.fromMe) return;

        const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
        const from = msg.key.remoteJid;

        if (text.startsWith('/ai ')) {
            const question = text.replace('/ai ', '').trim();
            await sock.sendMessage(from, { text: '⏳ بفكر في الاجابة...' });

            try {
                const result = await model.generateContent(question);
                await sock.sendMessage(from, { text: result.response.text() });
            } catch (e) {
                await sock.sendMessage(from, { text: '❌ خطأ من Gemini: ' + e.message });
            }
        }
    });
}

console.log(`🚀 لقيت ${proxies.length} بروكسي في الملف`);
console.log('هجربهم واحد ورا التاني لحد ما الاقي واحد شغال...\n');
tryConnect();