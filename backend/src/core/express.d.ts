import type { AuthContext } from "../services/authProvider.js";

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
export {};
