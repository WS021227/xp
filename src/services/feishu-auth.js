import { feishuConfig } from "../config/feishu.env.js";
import { userDataMemory } from "../store/userDataStore.js";
import crypto from "crypto";

/**
 * 获取应用级 tenant_access_token（可按需加缓存，临近过期刷新）
 */
async function getTenantAccessToken() {

    // 先查缓存
    const tenant_access_token = userDataMemory.get('tenant_access_token');
    if (tenant_access_token) return tenant_access_token;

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

    // 缓存,提前5分钟清理
    const key = `tenant_access_token`;
    userDataMemory.set(key, data.tenant_access_token, (data.expire - 300) * 1000);
    return data.tenant_access_token;
}

/**
 * 用授权回调拿到的 code 换取 user_access_token
 * @param {string} code - 飞书回调 query 中的 code
 */
export async function getUserTokenByCode(code, state) {
    if (!code) {
        throw new Error("缺少授权 code");
    }

    if (!state) {
        throw new Error("缺少 state");
    }

    const stateKey = `feishu:oauth:state:${state}`;
    const stateData = userDataMemory.get(stateKey);
    if (!stateData?.open_id) {
        throw new Error("state 失效或不存在");
    }
    // 先取出发起授权的用户，避免兑换过程中 state 过期或被重复使用。
    userDataMemory.delete(stateKey);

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

    // 按授权发起用户保存凭证，避免与用户资料缓存混用。
    const user_token_data = json.data;
    const expiresInMs = Number(user_token_data.expires_in) * 1000;
    const tokenTtlMs = expiresInMs > 0
        ? Math.max(expiresInMs - 60_000, 1_000)
        : 24 * 60 * 60 * 1000;
    userDataMemory.set(`feishu:auth:${stateData.open_id}`, user_token_data, tokenTtlMs);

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
        `${feishuConfig.feishuBaseUrl}/open-apis/authen/v1/oidc/refresh_access_token`,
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
export function createOauthState(open_id) {
    const state = crypto.randomBytes(16).toString("hex");
    // 缓存state，创建state -> open_id 映射关系
    userDataMemory.set(`feishu:oauth:state:${state}`, { state, open_id }, 1000 * 60 * 8);
    return state;
}

/**
 * 构建飞书 OAuth 授权跳转链接
 */
export function buildAuthorizeUrl(open_id) {

    if (!feishuConfig.feishuAppId) {
        throw new Error("缺少 FEISHU_APP_ID");
    }
    if (!feishuConfig.feishucallback) {
        throw new Error("缺少 FEISHU_REDIRECT_URI");
    }
    if (!open_id) {
        throw new Error("缺少 open_id");
    }

    const state = createOauthState(open_id);

    const url = new URL("https://open.feishu.cn/open-apis/authen/v1/authorize");
    url.searchParams.set("app_id", feishuConfig.feishuAppId);
    url.searchParams.set("redirect_uri", feishuConfig.feishucallback);
    url.searchParams.set("state", state);

    return url.toString();
}

/**
 * 
 * @param {*} user_token 使用user_token获取用户基本信息
 * @param {*} config {{openId?: string, open_id?: string, ttlMs?: number}}
 * @returns 
 */
export async function getUserInfoByUserToken(user_token, config) {
    if (!user_token) throw new Error("user_token 不能为空");

    const openId = config?.openId ?? config?.open_id;
    if (!openId) throw new Error("缺少 open_id");

    // 先读缓存
    const cacheKey = `feishu:profile:${openId}`;
    const value = userDataMemory.get(cacheKey);
    if (value) return value;

    const url = new URL(
        `${feishuConfig.feishuBaseUrl}/open-apis/authen/v1/user_info`
    );

    const res = await fetch(url, {
        headers: { Authorization: `Bearer ${user_token}` },
    });
    const data = await res.json();

    if (!res.ok || data.code !== 0) {
        throw new Error(`查询飞书用户失败: ${data.code} ${data.msg}`);
    }

    const user = data.data?.user ?? null;
    if (user && user.open_id !== openId) {
        throw new Error("飞书用户身份与授权用户不匹配");
    }

    const basicInfo = user
        ? {
            openId: user.open_id,
            userId: user.user_id,
            unionId: user.union_id,
            name: user.name,
            enName: user.en_name,
            avatar: user.avatar?.avatar_240 ?? user.avatar?.avatar_origin,
            email: user.email,
            mobile: user.mobile,
            status: user.status,
        }
        : null;

    if (basicInfo) {
        userDataMemory.set(cacheKey, basicInfo, config?.ttlMs ?? 24 * 60 * 60 * 1000);
    }

    console.log("用户信息", basicInfo);

    return basicInfo;
}