// The Vercel project builds from frontend/ in isolation. Keep the transport
// codec inside its build root and share the same implementation with all clients.
export * from "../frontend/src/lib/wire";
