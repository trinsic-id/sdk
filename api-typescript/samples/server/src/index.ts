import "express-async-errors"; // 👈 this must come before your routes
import { SessionsApi, Configuration, ResponseError } from "@trinsic/api";
import { sharedRoutes } from "./shared";
import { hostedRoutes } from "./hosted";
import path from "path";
import express from "express";
import { Request, Response, NextFunction } from "express";
import { directRoutes } from "./direct";
import { config } from "dotenv";
import { existsSync } from "fs";

if (existsSync(".env")) {
  config(); // Load .env if it exists
  console.log(".env file loaded");
} else {
  console.log("No .env file found, continuing without it");
}

const app = express();
const PORT = Number(process.env.PORT ?? 3000);

const newConfiguration = new Configuration({
  // For EU data residency, set TRINSIC_API_BASE_URL to https://api.eu.trinsic.id.
  basePath: process.env.TRINSIC_API_BASE_URL?.trim().replace(/\/+$/, "") || undefined,
  accessToken: process.env.TRINSIC_ACCESS_TOKEN!,
});
const sessionsApi = new SessionsApi(newConfiguration);

app.use(express.json());

sharedRoutes(app, sessionsApi);
hostedRoutes(app, sessionsApi);
directRoutes(app, sessionsApi);

// Serve web SDK
app.use(
  "/assets",
  express.static(path.join("../../../ui-web/samples/dist/assets"))
);

app.use(async (err: any, req: Request, res: Response, next: NextFunction) => {
  try {
    if (err?.response?.body) {
      const content = await err.response.text();
      console.error(
        `Request failed with status ${err.response.status}: ${content}`
      );
    } else {
      console.error(err);
    }
  } catch (e) {
    console.error("Error reading error response", e);
  }
  res.status(err instanceof ResponseError ? err.response.status : err.statusCode || 500).json({
    message:
      `Request failed: check the logs on the backend for more information. ${err.message}` ||
      "Request failed: check the logs on the backend for more information.",
  });
});

app.listen({ port: PORT, host: process.env.SAMPLE_HOST }, () => {
  console.log(`Server running at http://localhost:${PORT}/`);
});
