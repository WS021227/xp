/**
 * 飞书授权链接、换取token
 */

import { feishuConfig, feishuWsClient } from "../config/feishu.env.js";
import crypto from "crypto";

/**
 * 获取应用级 tenant_access_token（可按需加缓存，临近过期刷新）
 */
async function getTenantAccessToken() {
    const res = await fetch(
        `${feishuConfig.feishuBaseUrl}/open-apis/auth/v3/tenant_access_token/internal`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                app_id: feishuConfig.feishuAppId,
                app_secret: feishuConfig.feishuAppSecret,
            }),
        }
    );

    const data = await res.json();
    if (!res.ok || data.code !== 0) {
        throw new Error(`获取 tenant_access_token 失败: ${JSON.stringify(data)}`);
    }
    return data.tenant_access_token;
}

/**
 * 用授权回调拿到的 code 换取 user_access_token
 * @param {string} code - 飞书回调 query 中的 code
 */
export async function exchangeCodeForUserToken(code) {
    if (!code) {
        throw new Error("缺少授权 code");
    }

    const tenantToken = await getTenantAccessToken();

    const payload = {
        grant_type: "authorization_code",
        code,
        app_id: feishuConfig.appId || feishuConfig.app_id,
        app_secret: feishuConfig.appSecret || feishuConfig.app_secret,
    };

    // 飞书 OIDC v1 换取用户身份与 user_access_token
    const res = await fetch(
        `${feishuConfig.feishuBaseUrl}/open-apis/authen/v1/oidc/access_token`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${tenantToken}`,
            },
            body: JSON.stringify(payload),
        }
    );

    const json = await res.json();
    if (!res.ok || json.code !== 0) {
        throw new Error(`换取 user_token 失败: ${JSON.stringify(json)}`);
    }

    // 返回字段通常包含：access_token, refresh_token, expires_in, refresh_expires_in, open_id, union_id
    return json.data;
}

/**
 * 用 refresh_token 刷新过期的 user_access_token
 * @param {string} refreshToken
 */
export async function refreshUserToken(refreshToken) {
    if (!refreshToken) {
        throw new Error("缺少 refresh_token");
    }

    const tenantToken = await getTenantAccessToken();

    const res = await fetch(
        `${feishuConfig.FEISHU_BASE_URL}/open-apis/authen/v1/oidc/refresh_access_token`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${tenantToken}`,
            },
            body: JSON.stringify({
                grant_type: "refresh_token",
                refresh_token: refreshToken,
            }),
        }
    );

    const json = await res.json();
    if (!res.ok || json.code !== 0) {
        throw new Error(`刷新 user_token 失败: ${JSON.stringify(json)}`);
    }

    return json.data;
}

/**
 * 
 * @param {*} 生成state，用作获取用户授权使用
 * @returns 
 */
export function createOauthState() {
    const state = crypto.randomBytes(16).toString("hex");
    return state;
}

/**
 * 构建飞书 OAuth 授权跳转链接
 */
export function buildAuthorizeUrl() {

    if (!feishuConfig.feishuAppId) {
        throw new Error("缺少 FEISHU_APP_ID");
    }
    if (!feishuConfig.feishucallback) {
        throw new Error("缺少 FEISHU_REDIRECT_URI");
    }

    const state = createOauthState();

    const url = new URL("https://open.feishu.cn/open-apis/authen/v1/authorize");
    url.searchParams.set("app_id", feishuConfig.feishuAppId);
    url.searchParams.set("redirect_uri", feishuConfig.feishucallback);
    url.searchParams.set("state", state);

    return url.toString();
}