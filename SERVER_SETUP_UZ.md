# MMTB Smeta — Windows Server, GitHub Avto-Yangilash va Shaxsiy Domen Yo‘riqnomasi

Ushbu qo‘llanma **MMTB Smeta** dasturini o‘zingizning Windows kompyuteringizga (server kompyuter sifatida) o‘rnatish, GitHub orqali **avtomatik yangilanadigan** qilish va kelajakda **shaxsiy domen** orqali internetga xavfsiz chiqarish tartibini tushuntiradi.

---

## 1-bosqich. Kerakli dasturlar (bir marta o‘rnatiladi)

1. **Node.js (LTS, v20+)** — https://nodejs.org
2. **Git for Windows** — https://git-scm.com/download/win

O‘rnatilgach, PowerShell yoki CMD oynasida tekshiring:

```powershell
node -v
git --version
```

---

## 2-bosqich. Loyihani GitHub’ga ulash va Windows kompyuterga ko‘chirish

### A) AI Studio’dan GitHub’ga ulash (yoki ZIP orqali yuklash)
1. **GitHub.com** saytiga kiring (akkauntingiz bo‘lmasa, bepul ro‘yxatdan o‘ting).
2. AI Studio tepasidagi **GitHub** (yoki **Export / Save to GitHub**) tugmasini bosib, GitHub akkauntingizni ulang va yangi ombor (masalan `mmtb-smeta`, **Private** — yopiq) yarating.
   - *(Agar GitHub tugmasi ko‘rinmasa: loyihani **Download / Export ZIP** qilib yuklab oling, GitHub’da yangi `mmtb-smeta` ombor oching va papkani ichiga `git init` → `git push` qiling.)*

### B) Windows server kompyuteringizga ko‘chirib olish
Windows’da **PowerShell** ni oching va quyidagi buyruqlarni kiriting (`SIZNING_LOGIN` o‘rniga o‘zingizning GitHub loginingizni yozing):

```powershell
git clone https://github.com/SIZNING_LOGIN/mmtb-smeta.git D:\MMTB_Smeta
cd D:\MMTB_Smeta
npm install
```

*(Agar ombor **Private** bo‘lsa, birinchi marta `git clone` qilganingizda brauzer oynasi ochilib GitHub’ga kirishni so‘raydi — bir marta tasdiqlasangiz kifoya, keyin avtomat eslab qoladi.)*

---

## 3-bosqich. `.env` faylini sozlash (parollar va D:\ sinxron papka)

Loyiha papkasida (`.env.example` dan nusxa olib) `.env` fayl yarating:

```env
ECONOMIST_PASSCODE=sizning_iqtisodchi_parolingiz
ACCOUNTANT_PASSCODE=sizning_buxgalter_parolingiz
MMTB_SYNC_DIR=D:\MMTB_UzASBO_Sync
```

> **Muhim:** `.env`, `.data/` (barcha yillar arxivi va e’lon qilingan qoldiqlar) va `MMTB_UzASBO_Extension/` papkalari `.gitignore` ichida himoyalangan. GitHub’dan yangilanish kelganda ma’lumotlaringiz **hech qachon o‘chmaydi**.

---

## 4-bosqich. Server va Kengaytmani avtomatik yangilanadigan qilish

Loyiha papkasidagi **`START_SERVER.bat`** faylini ikki marta bosing.

U quyidagilarni avtomatik bajaradi:
1. Ilovani `npm run build` bilan tayyorlaydi, **`D:\MMTB_Smeta\MMTB_UzASBO_Extension`** kengaytma papkasini yaratadi va **`http://localhost:3000`** da serverni ishga tushiradi.
2. Har **60 soniyada** GitHub’ni tekshirib turadi (`git fetch`).
3. Siz GitHub’ga yangi o‘zgarish `push` qilganingizda, server o‘zi avtomatik ravishda:
   - `git pull --ff-only` qiladi,
   - kerak bo‘lsa `npm install` bajaradi,
   - `npm run build` qilib yangi versiyani yig‘adi,
   - `D:\MMTB_Smeta\MMTB_UzASBO_Extension` kengaytma papkasini yangilaydi,
   - serverni toza qayta ishga tushiradi (`.data/` va `.env` saqlanib qoladi).

### Chrome/Edge kengaytmasini bir marta ulash (keyin o‘zi yangilanadi!)
1. Chrome/Edge da **`chrome://extensions`** (yoki `edge://extensions`) sahifasini oching.
2. Yuqori o‘ngda **Developer mode** ni yoqing.
3. **Load unpacked** tugmasini bosib **`D:\MMTB_Smeta\MMTB_UzASBO_Extension`** papkasini tanlang (faqat 1 marta!).
4. Keyinchalik GitHub’ga yangilanish yuborganingizda `START_SERVER.bat` o‘sha papkani yangilaydi, siz tepada **M** belgisini bosganingizda esa kengaytma yangi versiyani sezib **o‘zi avtomatik qayta yuklanadi** (`D:\` papka ruxsati ham saqlanib qoladi).

### Qora oynasiz yashirin fonda + kompyuter yonganda avtomatik ishga tushirish (Tavsiya etiladi!)
1. Loyiha papkasidagi **`INSTALL_AUTOSTART.bat`** faylini **bir marta** ikki marta bosing.
2. U avtomatik ravishda:
   - Windows Startup papkasiga `START_HIDDEN.vbs` yorlig‘ini qo‘shadi (kompyuter o‘chib-yonganda hech qanday qora oynasiz o‘zi ishga tushadi),
   - server va GitHub avto-yangilanishini darhol yashirin fonda yoqadi.
3. Shundan keyin oynani yopib yuboraverasiz — **`http://localhost:3000`** doim ishlab turadi, loglar esa `.data\server-runner.log` fayliga yoziladi.
4. Agar biror sabab bilan yashirin serverni to‘xtatmoqchi bo‘lsangiz, **`STOP_SERVER.bat`** ni ikki marta bosing.

---

## 5-bosqich. Kelajakda shaxsiy domen ulab internetga chiqarish (Eng oson va xavfsiz usul)

Ofis internetida statik IP bo‘lmasa ham, routerda port ochmasdan **bepul HTTPS (SSL)** bilan domen ulash uchun **Cloudflare Tunnel (`cloudflared`)** tavsiya etiladi:

1. Domen sotib oling (masalan, `smeta.sizningdomen.uz` yoki `.uz` domen).
2. Bepul **Cloudflare** akkaunt ochib, domeningiz DNS’ini Cloudflare’ga ulang.
3. Cloudflare Zero Trust → **Networks → Tunnels → Create a tunnel → Cloudflared** bo‘limidan yangi tunnel yarating.
4. Windows kompyuterga Cloudflare bergan `cloudflared` xizmatini bitta buyruq bilan o‘rnating (Windows Service sifatida doimiy ishlaydi).
5. Tunnel ichida **Public Hostname** qo‘shing:
   - **Subdomain / Domain**: `smeta.sizningdomen.uz`
   - **Service Type**: `HTTP`
   - **URL**: `localhost:3000`
6. Tayyor! Buxgalterlar va siz dunyoning istalgan joyidan **`https://smeta.sizningdomen.uz`** orqali o‘z login/parolingiz bilan xavfsiz kirishingiz mumkin.
