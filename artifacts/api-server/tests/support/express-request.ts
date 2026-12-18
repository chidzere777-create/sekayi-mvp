import type { Express } from 'express'
import { ServerResponse } from 'node:http'
import { Readable } from 'node:stream'

// Exercise real Express parsing, serialization, status and binary responses
// without importing API startup or opening an externally reachable server.
export function expressRequest(
  app: Express,
  method: string,
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
) {
  const encoded = body === undefined ? undefined : JSON.stringify(body)
  const req: any = Readable.from(encoded === undefined ? [] : [Buffer.from(encoded, 'utf8')])
  req.method = method
  req.url = path
  req.headers = {
    ...(encoded === undefined ? {} : {
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(encoded)),
    }),
    ...extraHeaders,
  }
  req.socket = { remoteAddress: "127.0.0.1" }
  const res = new ServerResponse(req)
  return new Promise<{ status: number; headers: ReturnType<typeof res.getHeaders>; bytes: Buffer; body: any }>((resolve, reject) => {
    const chunks: Buffer[] = []
    const timer = setTimeout(() => reject(new Error(`Express request timed out: ${method} ${path}`)), 8000)
    res.write = ((chunk: any) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      return true
    }) as typeof res.write
    res.end = ((chunk?: any) => {
      clearTimeout(timer)
      if (chunk !== undefined) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      const bytes = Buffer.concat(chunks)
      const headers = res.getHeaders()
      try {
        resolve({ status: res.statusCode, headers, bytes,
          body: String(headers['content-type']).includes('application/json')
            ? JSON.parse(bytes.toString('utf8')) : undefined })
      } catch (error) {
        reject(error)
      }
      return res
    }) as typeof res.end
    app.handle(req, res, (error?: unknown) => {
      clearTimeout(timer)
      reject(error || new Error(`Unhandled Express request: ${method} ${path}`))
    })
  })
}
