import { buildAuthorizeUrl } from "./feishu-auth.js"
/**
 * 向用户发送文本消息。
 * @param {object} event 飞书消息接收事件。
 * @param {import("@larksuiteoapi/node-sdk").Client} client 飞书开放平台客户端。
 * @returns {Promise<void>} 消息发送完成后结束。
 */
async function replyToMessage(event, client) {
    const { message, sender } = event;

    if (sender.sender_type !== "user" || message.message_type !== "text") {
        return;
    }

    const { text } = JSON.parse(message.content);

    if (typeof text !== "string" || !text.trim()) {
        return;
    }

    try {
        await client.im.v1.message.create({
            params: {
                receive_id_type: "chat_id",
            },
            data: {
                receive_id: message.chat_id,
                content: JSON.stringify({ text: `收到：${text}` }),
                msg_type: "text",
            },
        });
    } catch (error) {
        console.log("message error:", error);
    }
}

/**
 * 向用户发送卡片通知
 * @param {*} event 
 * @param {*} client 
 */
async function replyToCard(event, client) {
    const { message, sender } = event;

    // 构建卡片 JSON 内容
    const cardContent = {
        config: {
            wide_screen_mode: true,
        },
        header: {
            title: {
                tag: 'plain_text',
                content: '授权通知',
            },
            template: 'blue', // 标题栏颜色：blue, wathet, turquoise, green, yellow, orange, red, carmine, violet, purple, indigo, grey
        },
        elements: [
            {
                tag: 'div',
                text: {
                    tag: 'lark_md',
                    content: '**申请人**：张三\n**内容**：申请购买服务器资源\n**时间**：2026-12-21',
                },
            },
            {
                tag: 'action',
                actions: [
                    {
                        tag: 'button',
                        text: {
                            tag: 'plain_text',
                            content: '查看详情',
                        },
                        type: 'primary',
                        url: 'https://www.feishu.cn', // 点击跳转链接
                    },
                ],
            },
        ],
    }

    try {
        // 3. 调用发送消息接口
        const res = await client.im.message.create({
            params: {
                // 可选值: open_id, user_id, union_id, email, chat_id
                receive_id_type: "chat_id",
            },
            data: {
                receive_id: message.chat_id,
                msg_type: 'interactive', // 卡片消息固定为 interactive
                content: JSON.stringify(cardContent), // 注意：必须序列化为 JSON 字符串
            },
        });

        console.log('发送成功:', res);
    } catch (error) {
        // 打印详细的飞书错误响应，方便排查权限或参数问题
        console.error('发送失败:', error?.response?.data || error);
    }
}

/**
 * 构建飞书授权通知卡片
 * @param {{ authUrl: string, title?: string, reason?: string, expiresMinutes?: number }} opts
 */
export function buildAuthNoticeCard({
    authUrl,
    title = "需要飞书账号授权",
    reason = "为了继续为你查询/处理个人数据，请先完成飞书账号授权。",
    expiresMinutes = 10,
}) {
    return {
        config: {
            wide_screen_mode: true,
            enable_forward: false,
        },
        header: {
            title: {
                tag: "plain_text",
                content: title,
            },
            template: "blue",
        },
        elements: [
            {
                tag: "div",
                text: {
                    tag: "lark_md",
                    content: `${reason}\n\n- 仅用于当前智能体任务，不会修改无关数据\n- 授权链接有效期约 **${expiresMinutes} 分钟**`,
                },
            },
            {
                tag: "hr",
            },
            {
                tag: "action",
                actions: [
                    {
                        tag: "button",
                        text: {
                            tag: "plain_text",
                            content: "立即授权",
                        },
                        type: "primary",
                        multi_url: {
                            url: authUrl,
                            pc_url: authUrl,
                            android_url: authUrl,
                            ios_url: authUrl,
                        },
                    },
                ],
            },
            {
                tag: "note",
                elements: [
                    {
                        tag: "plain_text",
                        content: "如未主动发起咨询，请忽略此卡片。",
                    },
                ],
            },
        ],
    };
}

/**
 * 向用户发送授权通知卡片
 * @param {string} openId - 接收用户的 open_id
 * @param {string} authUrl - 拼接好 state 的飞书 OAuth 授权链接
 */
async function sendAuthNoticeCard(event, client) {
    const { message, sender } = event;
    const authUrl = buildAuthorizeUrl();
    const card = buildAuthNoticeCard({ authUrl });

    const openId = sender.sender_id.open_id;

    return client.im.message.create({
        params: { receive_id_type: "open_id" },
        data: {
            receive_id: openId,
            msg_type: "interactive",
            content: JSON.stringify(card),
        },
    });
}

export { replyToMessage, replyToCard, sendAuthNoticeCard };