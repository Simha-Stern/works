# הוראות לסוכן הקוד: פריסה ל-Cloudflare Workers עם PostgreSQL

## המטרה
להריץ את הפרויקט כ-Worker אחד ב-Cloudflare: הפרונט (React + Vite) כקבצים סטטיים, והבקאנד (Fastify + TypeScript) תחת `/api/*`. מסד הנתונים הוא PostgreSQL ב-Neon, דרך Hyperdrive, עם Drizzle ORM. הקוד ב-GitHub, וכל push צריך לפרוס אוטומטית.

## מצב ידוע (אמת מול הקוד לפני שינוי)
- `worksClient/`: הפרונט, כולל `package.json` ו-`vite.config.ts`.
- `worksServer/`: הבקאנד. `src/app.ts` טוען את `plugins` ו-`routes` עם `@fastify/autoload`.
- `wrangler.jsonc` בתיקייה הראשית.
- `wrangler dev` כבר עלה והאתר הוצג מקומית. ה-API ומסד הנתונים עדיין לא אומתו.
- ייתכן שחלק מהקבצים שלהלן כבר קיימים. עדכן אותם, אל תיצור כפילויות.

## כללים
1. קרא את הקוד לפני שאתה משנה אותו. אם המציאות שונה מהמסמך, דווח והתאם.
2. אל תכתוב סיסמאות, מפתחות או מחרוזות חיבור לקבצים, ללוגים או ל-git. ודא ש-`.env` ו-`.dev.vars` נמצאים ב-`.gitignore`. אם סוד כבר נמצא בהיסטוריה של git, עצור ודווח.
3. בקש אישור לפני: `drizzle-kit push` או `migrate` על מסד מרוחק, מחיקת נתונים או קבצים, `git push`, ו-`wrangler deploy`.
4. אל תשבור את הרצת הפיתוח המקומית הקיימת.
5. שינויים מינימליים. בלי refactor שלא נדרש.

## משימות

### 1. סקירה
- קרא: `worksServer/src/**`, שני קובצי `package.json`, `vite.config.ts`, `drizzle.config.ts`, `wrangler.jsonc`.
- חפש `new Pool`, `new Client`, `drizzle(`, `listen(`, `fs`, `__dirname`, `localhost`, `process.env`.
- דווח על כל דבר שלא יעבוד ב-Workers: כתיבה לדיסק, חיבור גלובלי למסד, טיימרים בעלייה, ספריות native.

### 2. `wrangler.jsonc`
```jsonc
{
  "name": "works",
  "main": "./worksServer/src/worker.ts",
  "compatibility_date": "2026-12-21",
  "hyperdrive": [{ "binding": "HYPERDRIVE", "id": "<HYPERDRIVE_ID>" }],
  "assets": {
    "directory": "./worksClient/dist",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]
  }
}
```
אם ב-`vite.config.ts` מוגדר `build.outDir` אחר, התאם את `directory`.

### 3. `worksServer/src/plugins/db.ts`
חיבור חדש לכל בקשה. אין `Pool` או `Client` גלובליים.
```ts
import fp from 'fastify-plugin'
import { Client } from 'pg'
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres'

declare module 'fastify' {
  interface FastifyRequest { db: NodePgDatabase }
}

export default fp<{ getUrl?: () => string }>(async (fastify, opts) => {
  const clients = new WeakMap<object, Client>()
  fastify.decorateRequest('db', null as unknown as NodePgDatabase)

  fastify.addHook('onRequest', async (request) => {
    const connectionString = opts.getUrl?.() ?? process.env.DATABASE_URL
    const client = new Client({ connectionString })
    await client.connect()
    clients.set(request, client)
    request.db = drizzle(client)
  })

  fastify.addHook('onResponse', async (request) => {
    await clients.get(request)?.end()
  })
})
```
החלף כל שימוש בחיבור גלובלי קיים ב-`request.db`.

### 4. `worksServer/src/worker.ts`
`AutoLoad` לא מתאים ל-Workers, ולכן יש לייבא במפורש **את כל** הקבצים מ-`plugins` ומ-`routes`. רשימת הקבצים כאן היא דוגמה בלבד.
```ts
import { env } from 'cloudflare:workers'
import { httpServerHandler } from 'cloudflare:node'
import Fastify from 'fastify'
import db from './plugins/db'
import root from './routes/root'

const app = Fastify({ pluginTimeout: 0 })

app.register(db, { getUrl: () => (env as any).HYPERDRIVE.connectionString })
app.register(root, { prefix: '/api' })

await app.listen({ port: 3000 })

export default httpServerHandler({ port: 3000 })
```
- שמור על הקידומות ש-autoload יוצר לפי שמות התיקיות (למשל `routes/example` הופך ל-`/api/example`).
- אל תשנה את ההתנהגות של `app.ts` בפיתוח מקומי.

### 5. נתיבים בפרונט
- כל הקריאות לשרת צריכות להיות יחסיות ומתחילות ב-`/api`, בלי `localhost`.
- בדוק את `server.proxy` ב-`vite.config.ts`, כך שאותו נתיב יעבוד גם בפיתוח וגם ב-Worker. שים לב ל-`rewrite` שמסיר את `/api`.

### 6. תלויות ומסד נתונים
- ב-`worksServer` נדרשים: `pg`, `drizzle-orm`, `fastify-plugin`. לפיתוח: `drizzle-kit`, `@types/pg`.
- בשורש נדרש `wrangler` כ-devDependency.
- המשתמש יוצר את המסד ב-Neon (בלי Connection pooling) ואת ה-Hyperdrive, ומספק את ה-ID:
  `npx wrangler hyperdrive create works-db --connection-string="..." --caching-disabled`
- לבדיקה מקומית המשתמש מגדיר את `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` בסביבה.

### 7. אימות
```powershell
npm install --prefix worksServer
npm install --prefix worksClient
npm run build --prefix worksClient
npx wrangler dev
```
- `/` ורענון של נתיב פנימי באתר מחזירים את האפליקציה.
- נתיבי `/api` מחזירים JSON ולא את `index.html`.
- לפחות קריאה אחת וכתיבה אחת למסד עובדות, ועוברות כמה בקשות רצופות.
- בדיקות TypeScript והבדיקות הקיימות עוברות.

### 8. פריסה אוטומטית (המשתמש מגדיר בלוח הבקרה)
Workers & Pages → `works` → Settings → Builds → Connect
- Build command: `npm install --prefix worksServer && npm install --prefix worksClient && npm run build --prefix worksClient`
- Deploy command: `npx wrangler deploy`

## אם Fastify לא עולה ב-Workers
אל תחליף framework על דעת עצמך. הצג את השגיאה המלאה ואת האפשרויות, ובקש החלטה.

## דוח בסיום
מה שונה, מה נבדק בפועל, מה לא נבדק, ומה נשאר למשתמש לעשות.
