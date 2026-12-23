import express from "express";

const router = express.Router();
import feishuRouter from "./feishu.js";

router.get("/", (req, res) => {
  res.send("首页")
});

router.use("/feishu", feishuRouter);

export default router;
