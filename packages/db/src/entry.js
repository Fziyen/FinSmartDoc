// Runtime entry, see package.json "exports". Types come from index.ts. In development
// tsx and Vitest resolve './index.js' to index.ts; on Vercel, which compiles the .ts
// files it ships but leaves package.json alone, it is the compiled index.js (ADR 0012).
export * from './index.js';
