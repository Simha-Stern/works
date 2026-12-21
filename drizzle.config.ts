import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  schema: './worksServer/src/features/*/*.schema.ts',
  out: './worksServer/drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? ''
  }
})
