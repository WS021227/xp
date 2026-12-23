import express from "express";
import { fileURLToPath } from "url";
import { exchangeCodeForUserToken } from "../services/feishu-auth.js"
import { log } from "console";

const router = express.Router();

/**
 * 飞书回调地址
 * 用户授权后，向此接口发送code
 */
router.get("/callback", (req, res) => {
    const htmlPath = fileURLToPath(new URL("../views/auth.html", import.meta.url));
    res.sendFile(htmlPath);
});

/**
 * code换取user_token
 */
router.post("/getUserToken", async (req, res) => {
    const code = (req.body || {}).code || "";
    const userTokenData = await exchangeCodeForUserToken(code);
    res.send(userTokenData);
})

export default router;
