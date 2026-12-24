/**
 * 网络请求
 */

import express from "express";
import path from "path";
import { errorHandler } from "./middleware/errorHandler.js";
import { notFoundHandler } from "./middleware/notFoundHandler.js";
import routes from "./routes/index.js";

export function createApp() {
    const app = express();

    app.use("/feishu", express.static(path.resolve(process.cwd(), "src/views")));
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));

    app.use("/", routes);

    app.use(notFoundHandler);
    app.use(errorHandler);

    return app;
}