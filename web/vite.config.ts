import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The dashboard reuses ../agent/brain.ts (forecast) and ../shared/abi.ts, so
// it and the agent always agree on what is due and how the vault is called.
export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: [".."] } },
});
