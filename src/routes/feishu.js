import express from "express";
import { fileURLToPath } from "url";
import { getUserTokenByCode } from "../services/feishu-auth.js"

const router = express.Router();

/**
 * 飞书回调地址
 * 用户授权后，开放平台向此接口发送code
 */
router.get("/callback", (req, res) => {
    const htmlPath = fileURLToPath(new URL("../views/auth.html", import.meta.url));
    res.sendFile(htmlPath);
});

/**
 * code换取user_token
 */
router.post("/getUserToken", async (req, res) => {
    const { code, state } = req.body;
    const userTokenData = await getUserTokenByCode(code, state);
    res.send(userTokenData);
})

export default router;
