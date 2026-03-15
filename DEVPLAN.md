# DEVPLAN — חי | תוכנית המשך פיתוח

> עדכון אחרון: 15 מרץ 2026

---

## 🟢 מה נבנה עד כה (Current State)

### תשתית בסיס
- [x] שרת Node.js + Express + Socket.io (port 3007)
- [x] SQLite עם better-sqlite3 (סינכרוני, ללא callback)
- [x] Static file serving של ה-PWA מהשרת
- [x] Auto-reconnect בצד הלקוח (Infinity attempts)

### ניהול קבוצות
- [x] יצירת קבוצה עם קוד אקראי (6 תווים hex)
- [x] הצטרפות דרך קוד ידני
- [x] הצטרפות דרך QR code (jsQR + canvas)
- [x] QR code PNG דרך `/api/qr?url=...`
- [x] **[NEW]** דף נחיתה (landing.html) עם בועות מונפשות
- [x] **[NEW]** יצירת קבוצה עם קטגוריה + פינג + סף + אישור
- [x] **[NEW]** `POST /api/create-group` → מחזיר קוד
- [x] **[NEW]** `GET /api/group-settings` → הגדרות קבוצה
- [x] **[NEW]** Redirect `/?g=CODE&creator=NAME` → כניסה אוטומטית

### נוכחות ואישור
- [x] Hold-to-confirm (לחץ והחזק 1.5 שניות) — anti-fake gesture
- [x] Live hold broadcast — כל החברים רואים את ה-progress בזמן אמת
- [x] Confirmation flash animation על הכרטיסייה
- [x] Status badge: ✓ בסדר / ⚠ מאחר / ○ לא דיווח
- [x] צבע טבעת הזמן (ירוק → כתום → אדום לפי שעות)
- [x] הודעה קצרה עם אישור (עד 40 תווים)
- [x] **[NEW]** Ping reminder banner — מופיע לפי הפינג של הקבוצה
- [x] **[NEW]** `ping_reminder` event מהשרת (1-min master tick)

### היסטוריה
- [x] שמירת 50 אישורים אחרונים לכל חבר ב-DB
- [x] History sheet (bottom-sheet) עם 10 אחרונים
- [x] כולל הודעה + חותמת זמן עברית

### SOS
- [x] כפתור SOS — לחץ והחזק 1.5 שניות
- [x] SOS Overlay עם ויברציה ל-all clients
- [x] Emit `sos` event לכל הקבוצה

### התראות טיל (פיקוד העורף)
- [x] Polling כל 3 שניות ל-pikud-haoref-api
- [x] Red Alert Overlay + ויברציה
- [x] רשימת ערים + הנחיות מקלט
- [x] Auto-request status_request אחרי 90 שניות
- [x] כפתור "אני בסדר" → מאשר נוכחות עם הודעה "🛡️ בממ"ד — בסדר"
- [x] alert_end event → toast

### רדיו חי
- [x] Mini radio player (כאן ב׳ / כאן ג׳ / גל"צ)
- [x] HLS.js lazy-loaded לסטרימינג HLS
- [x] פתיחה אוטומטית בזמן צבע אדום
- [x] כפתור 📻 ב-topbar
- [x] ✕ סגירה עוצרת הפעלה

### תמונות פרופיל
- [x] Camera capture / file upload
- [x] Base64 עם resize ל-72px ב-canvas
- [x] עדכון live לכל הקבוצה דרך `update_photo`
- [x] שמירה ב-DB + localStorage

### Push Notifications
- [x] VAPID key generation + storage
- [x] Subscribe / store subscription ב-DB
- [x] תזכורת push כל 30 דקות למי שלא אישר 8+ שעות
- [x] SW handles notification click → focus

### אישור חברים (Member Approval)
- [x] **[NEW]** `approvalRequired` per group
- [x] **[NEW]** `pending_members` DB table
- [x] **[NEW]** `screen-pending` — מסך המתנה לחבר
- [x] **[NEW]** Owner רואה כרטיסיות ממתינות עם כפתורי אשר/דחה
- [x] **[NEW]** `pendingSockets` in-memory map
- [x] **[NEW]** Auto re-register socket on reconnect while pending

---

## 🔧 לחזק — Strengthen / Harden

### ביצועים ויציבות
- [ ] **Rate limiting** — `express-rate-limit` על כל ה-endpoints (בעיקר `ping_status` ו-`create-group`)
- [ ] **Input validation** — sanitize כל שדה (שם, קוד, הודעה) למניעת XSS/injection
- [ ] **Group size limit** — עצור join לקבוצה מעל 50 חברים
- [ ] **Push notification retry** — exponential backoff בעת כשל שליחה
- [ ] **SQLite WAL mode** — `PRAGMA journal_mode=WAL` לביצועים טובים יותר תחת עומס
- [ ] **Server restart recovery** — `pendingSockets` map אובד. לאחר restart, clean up `pending_members` table או שלח `join_pending` מחדש לכל socket שמחבר
- [ ] **keepAlive** — WebSocket heartbeat מול load balancer timeouts

### אבטחה
- [ ] **VAPID secret env var** — כרגע `vapid.json` בדיסק (gitignored), צריך `.env` + `process.env.VAPID_*`
- [ ] **Group code entropy** — 6 hex chars = 16M combinations, מספיק אבל אפשר להוסיף expiry או max-join-attempts
- [ ] **Photo size cap** — כרגע 5MB limit על JSON, resize ב-client, אבל אין server-side validation
- [ ] **CORS** — כרגע `origin: '*'`, צריך לנעול ל-domain בפרודקשן

### UX/עיצוב
- [ ] **Dark/light theme** — כרגע dark בלבד
- [ ] **Accessibility** — aria labels, keyboard nav
- [ ] **Hebrew font** — טוען system font, אפשר להוסיף Heebo/Assistant מ-Google Fonts
- [ ] **Onboarding tooltip** — הסבר על hold-to-confirm לחדשים
- [ ] **Offline banner** — הצג את ה-SW cache status

---

## ➕ להוסיף — Features to Add

### קבוצה ומשתמשים
- [ ] **Group admin transfer** — בעל הקבוצה יכול למנות admin אחר
- [ ] **Kick member** — הסרת חבר מהקבוצה
- [ ] **Group settings edit** — שינוי pingInterval / maxMissed / approvalRequired לאחר יצירה
- [ ] **Multiple groups** — משתמש יכול להיות בכמה קבוצות (כרגע localStorage שומר קבוצה אחת)
- [ ] **Group name display** — הצגת שם הקבוצה מה-DB (לא רק הקוד)

### התראות ומצב
- [ ] **Push on approval/denial** — push notification לחבר כשאושר/נדחה
- [ ] **Push on SOS** — push מיידי לכל החברים (לא מחכה ל-30 דקות)
- [ ] **Custom missed threshold alert** — התראה כשחבר החמיץ `maxMissed` פינגים
- [ ] **Group-level alert banner** — "ד׳׳ר לא אישר מזה 3 שעות" לכל הקבוצה
- [ ] **Escalation protocol** — אחרי X החמצות → SOS אוטומטי + התראה לכל הקבוצה

### תקשורת
- [ ] **Quick reactions** — 👍 אני בסדר / 🆘 צריך עזרה / 📍 כאן כרגע (ללא הקלדה)
- [ ] **Location sharing** — שיתוף מיקום GPS אופציונלי עם confirmation
- [ ] **Voice note** — הקלטה קצרה (5-10 שניות) במקום הודעת טקסט

### ניהול ופרודקשן
- [ ] **Admin dashboard** — סטטיסטיקות קבוצה: confirmation rate, avg response time
- [ ] **Export history** — הורדת CSV/PDF של היסטוריית אישורים
- [ ] **Group QR poster** — PDF/PNG להדפסה עם QR גדול לשיתוף
- [ ] **Webhook support** — POST ל-URL חיצוני כשחבר לא מאשר (לאינטגרציה עם מערכות חיצוניות)

### תשתית
- [ ] **Docker compose** — server + nginx + certbot
- [ ] **PM2 / systemd** — process manager לשרת
- [ ] **HTTPS setup guide** — Nginx reverse proxy + Let's Encrypt
- [ ] **Environment config** — `.env.example` עם כל המשתנים
- [ ] **DB migrations** — Flyway/custom migration system (במקום `ALTER TABLE` בקוד)

---

## 🐛 לתקן — Bugs & Tech Debt

### קריטי
- [ ] **pikud-haoref-api חסר ב-package.json** ✅ תוקן בגרסה זו — נוסף לdependencies
- [ ] **Creator URL leak** — `/?g=CODE&creator=NAME` אם משתף ב-WhatsApp → כל מי שיפתח ייכנס בשם של הבעלים. **Fix:** בדוק אם השם כבר קיים בקבוצה — אם כן, דרוש אישור
- [ ] **pending_members orphan rows** — אחרי server restart, rows ב-`pending_members` ש-socket כבר לא קיים לא נוקו. **Fix:** cleanup pending_members שנוצרו לפני יותר מ-24 שעות

### בינוני
- [ ] **Radio streams HTTP** — כמה streams הם `http://` וייכשלו על HTTPS page (mixed content). **Fix:** כל הסטרימים צריכים HTTPS או proxy דרך השרת
- [ ] **History trim race** — `stmtTrimHistory` רץ אחרי כל `ping_status`, יכול להיות slow על DB גדול. **Fix:** batch trim כל שעה
- [ ] **Galatz closure** — גל"צ הפסיק שידורים ב-1 מרץ 2026 לפי דיווחים. **Fix:** החלף ב-ICY/Kan Reshet Bet (הכי מהיר לאישור)
- [ ] **QR library CDN** — jsQR נטען מ-CDN בכל פעם. **Fix:** bundle locally
- [ ] **`S.lastPing` is a string** — `new Date(S.lastPing)` יכול להיכשל אם הערך corrupted. **Fix:** validate before `new Date()`

### קוסמטי / DX
- [ ] **`package.json` name field** — עדיין "ticme-server", שנה ל-"chai-server"
- [ ] **`server.js` — DB path** — `path.join(__dirname, 'chai.db')` נשאר מהישן, אוקיי אבל מוזר בmonorepo
- [ ] **Console logs** — להמיר ל-structured logging (morgan / winston) לפרודקשן
- [ ] **Socket.io CORS** — `origin: '*'` — לנעול לפרודקשן

---

## 📐 ארכיטקטורה נוכחית

```
client/landing.html  →  POST /api/create-group  →  redirect /?g=CODE&creator=NAME
client/index.html    ←→  Socket.io  ←→  server/server.js
                     ←→  REST API   ←→  SQLite (chai.db)
                                    ←→  Pikud HaOref API (polling 3s)
                                    ←→  Web Push (VAPID)
```

### DB Tables
| Table | מטרה |
|-------|------|
| `members` | חברי קבוצה, photo, updatedAt, online |
| `push_subs` | VAPID subscriptions |
| `history` | 50 אחרונים לכל חבר |
| `groups` | הגדרות קבוצה (NEW) |
| `pending_members` | ממתינים לאישור (NEW) |

### Socket Events
| Event | כיוון | מטרה |
|-------|-------|------|
| `join` | client→server | הצטרפות + אישור נוכחות |
| `ping_status` | client→server | אישור נוכחות עם timestamp |
| `group_update` | server→room | רענון רשימת חברים |
| `ping_ack` | server→client | אישור קבלת ping |
| `hold_start/progress/cancel` | client→room | broadcast hold animation |
| `sos` | client→room | קריאת מצוקה |
| `red_alert` / `alert_end` | server→all | התראת טיל |
| `ping_reminder` | server→room | תזכורת פינג (NEW) |
| `join_pending` | server→client | חבר ממתין לאישור (NEW) |
| `join_approved` | server→client | אישור הצטרפות (NEW) |
| `join_denied` | server→client | דחיית הצטרפות (NEW) |
| `pending_request` | server→room | בקשת הצטרפות חדשה (NEW) |
| `approve_member` | client→server | בעל הקבוצה מאשר (NEW) |
| `deny_member` | client→server | בעל הקבוצה דוחה (NEW) |

---

## 🗺️ רודמפ מוצע

### Phase 1 — Production Ready (1-2 שבועות)
1. HTTPS + Docker + PM2
2. Rate limiting + input validation
3. `.env` config + VAPID env vars
4. DB migrations system
5. Fix creator URL issue
6. Fix pending_members cleanup

### Phase 2 — Group Management (2-3 שבועות)
1. Multiple groups per user
2. Group settings edit
3. Kick member
4. Group name display
5. Push on SOS

### Phase 3 — Communication Layer (3-4 שבועות)
1. Quick reactions (👍/🆘/📍)
2. Location sharing
3. Escalation protocol (missed → auto-SOS)
4. Admin dashboard

### Phase 4 — Growth (4-8 שבועות)
1. Landing page SEO + deploy
2. Webhook support
3. Export history
4. Multi-language (Arabic)
5. Voice notes
