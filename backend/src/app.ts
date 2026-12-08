import cors from "cors";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { errorHandler } from "./http/errorHandler.js";
import { allowedOrigins, csrfOriginProtection, requestAuditLogger } from "./http/security.js";
import { api } from "./http/routes.js";
import { AppError } from "./core/appError.js";
import { supabaseRequestContext } from "./infrastructure/supabaseClient.js";
import { authCookieSecret } from "./http/supabaseAuthController.js";
import { postgresDatabaseMiddleware } from "./infrastructure/postgresDatabase.js";

export const app = express();
app.disable("x-powered-by");
app.set("trust proxy", process.env.NODE_ENV === "production" ? 1 : false);
app.use(helmet({
  contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], imgSrc: ["'self'", "data:"], styleSrc: ["'self'"], scriptSrc: ["'self'"], connectSrc: ["'self'", ...allowedOrigins] } },
  referrerPolicy: { policy: "strict-origin-when-cross-origin" },
}));
app.use((_req, res, next) => { res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()"); next(); });
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    callback(new AppError(403, "ORIGIN_FORBIDDEN", "Origem da requisição não autorizada."));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  allowedHeaders: ["Content-Type"],
}));
app.use(cookieParser(authCookieSecret));
app.use(express.json({ limit: "32kb" }));
app.use("/api", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
app.use("/api", supabaseRequestContext);
app.use("/api", postgresDatabaseMiddleware);
app.use(requestAuditLogger);
app.use(csrfOriginProtection);
app.use("/api", api);
app.use(errorHandler);
