/**
 * 飞书授权链接、换取token
 */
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

    // 校验state
    if (!verifyState(state)) {
        throw new Error("state 失效或不存在");
    }

    // 先查缓存
    // const memory_usertoken = userDataMemory.get(`feishu:userData:${}`);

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

    // 缓存用户信息
    const user_token_data = json.data;
    const stateDate = userDataMemory.get(`feishu:userData:${state}`);
    userDataMemory.set(`feishu:userData:${stateDate.open_id}`, user_token_data, 60 * 60 * 24 * 1000);
    userDataMemory.delete(`feishu:userData:${state}`);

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
    userDataMemory.set(`feishu:userData:${state}`, { state: state, open_id: open_id }, 1000 * 60 * 8);
    return state;
}

/**
 * 校验开放平台回调，发送回的state
 * @param {*} state 
 */
function verifyState(state) {
    // 取用即销毁
    const stateObj = userDataMemory.get(`feishu:userData:${state}`);

    if (!stateObj) return false;
    return true;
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
 * @param {*} config {open_id,ttlMs}
 * @param {*} retry 网络波动时，是否再获取一次
 * @returns 
 */
export async function getUserInfoByUserToken(user_token, config, retry = true) {
    if (!user_token) throw new Error("user_token 不能为空");

    // 先读缓存
    const cacheKey = `feishu:userData:${config.openId}`;
    const value = userDataMemory.get(cacheKey);
    if (value) return value;

    const token = await getTenantAccessToken();
    const url = new URL(
        `${feishuConfig.feishuBaseUrl}/open-apis/authen/v1/user_info`
    );

    const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();

    // 常见 token 失效/鉴权错误码：清掉 token 缓存后重试一次
    if (retry && (res.status === 401 || data.code === 99991663 || data.code === 99991661)) {
        userDataMemory.delete('tenant_access_token');
        return getUserInfoByUserToken(user_token, config, false);
    }

    if (data.code !== 0) {
        throw new Error(`查询飞书用户失败: ${data.code} ${data.msg}`);
    }

    const user = data.data?.user ?? null;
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
        userDataMemory.set(cacheKey, basicInfo, config.ttlMs ?? 24 * 60 * 60 * 1000);
    }

    console.log("用户信息", basicInfo);

    return basicInfo;
}