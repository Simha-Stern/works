declare module 'cloudflare:workers' {
  export const env: unknown
}

declare module 'cloudflare:node' {
  export function httpServerHandler (options: { port: number }): ExportedHandler

  interface ExportedHandler {
    fetch: (request: Request, env: unknown, context: unknown) => Promise<Response>
  }
}
