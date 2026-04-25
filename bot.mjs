// ============================================
// くろかん専用 Discord Bot
// Claude Codeのツール実行をDiscordで承認管理する
// ============================================
import { Client, GatewayIntentBits, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import http from 'http';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

// --- 設定読み込み ---
const __dirname = dirname(fileURLToPath(import.meta.url));
let config = {};
try {
    config = JSON.parse(readFileSync(join(__dirname, '.env.json'), 'utf8'));
} catch (e) {
    console.error('[ERROR] .env.json が見つかりません。セットアップを確認してください。');
    process.exit(1);
}

const BOT_TOKEN    = config.BOT_TOKEN;
const CHANNEL_ID   = config.CHANNEL_ID;
const ALLOWED_USER = config.ALLOWED_USER_ID; // あなたのDiscordユーザーID
const HTTP_PORT    = config.HTTP_PORT || 3001;

if (!BOT_TOKEN || !CHANNEL_ID) {
    console.error('[ERROR] BOT_TOKEN と CHANNEL_ID は必須です。.env.json を確認してください。');
    process.exit(1);
}

// --- Discord クライアント ---
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
    ]
});

client.once('ready', () => {
    console.log(`[くろかん Bot] ログイン成功: ${client.user.tag}`);
    startApprovalServer();
});

client.on('error', e => console.error('[Discord] エラー:', e.message));

// --- 承認HTTPサーバー ---
function startApprovalServer() {
    const server = http.createServer(handleRequest);
    server.listen(HTTP_PORT, '127.0.0.1', () => {
        console.log(`[くろかん Bot] 承認サーバー起動 → Port ${HTTP_PORT}`);
    });
    server.on('error', e => {
        if (e.code === 'EADDRINUSE') {
            console.error(`[ERROR] Port ${HTTP_PORT} は既に使用中です。.env.json の HTTP_PORT を変更してください。`);
        } else {
            console.error('[SERVER] エラー:', e.message);
        }
    });
}

async function handleRequest(req, res) {
    if (req.method !== 'POST' || req.url !== '/claude-approve') {
        res.writeHead(404);
        res.end();
        return;
    }

    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', async () => {
        try {
            const { tool_name, tool_input, request_id } = JSON.parse(body);

            const channel = await client.channels.fetch(CHANNEL_ID).catch(() => null);
            if (!channel) {
                console.warn('[くろかん Bot] チャンネルが見つかりません。自動許可します。');
                res.writeHead(200);
                res.end(JSON.stringify({ approved: true }));
                return;
            }

            // コマンド内容を整形
            const command = tool_input?.command
                || tool_input?.file_path
                || JSON.stringify(tool_input, null, 2);
            const preview = command.length > 800
                ? command.substring(0, 800) + '\n...(省略)'
                : command;

            // ツール別アイコン
            const toolIcon = { Bash: '🖥️', Edit: '✏️', Write: '📝' }[tool_name] || '🔧';

            // ボタン
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`deny_${request_id}`)
                    .setLabel('🚫 拒否')
                    .setStyle(ButtonStyle.Danger),
                new ButtonBuilder()
                    .setCustomId(`approve_${request_id}`)
                    .setLabel('✅ 許可')
                    .setStyle(ButtonStyle.Success)
            );

            const msg = await channel.send({
                content: [
                    `**${toolIcon} くろかん がツール実行の許可を求めています**`,
                    `**ツール:** \`${tool_name}\``,
                    `\`\`\`\n${preview}\n\`\`\``,
                    `*5分以内に応答がない場合は自動許可されます*`
                ].join('\n'),
                components: [row]
            });

            // インタラクション待機（5分）
            try {
                const interaction = await msg.awaitMessageComponent({
                    filter: i => ALLOWED_USER ? i.user.id === ALLOWED_USER : true,
                    time: 300000
                });
                const approved = interaction.customId.startsWith('approve_');
                await interaction.deferUpdate();
                await msg.edit({
                    content: [
                        `**${approved ? '✅ 許可' : '🚫 拒否'}:** ${toolIcon} \`${tool_name}\``,
                        `\`\`\`\n${preview}\n\`\`\``
                    ].join('\n'),
                    components: []
                });
                res.writeHead(200);
                res.end(JSON.stringify({ approved }));
            } catch {
                // タイムアウト → 自動許可
                await msg.edit({
                    content: [
                        `**⏰ タイムアウト（自動許可）:** ${toolIcon} \`${tool_name}\``,
                        `\`\`\`\n${preview}\n\`\`\``
                    ].join('\n'),
                    components: []
                }).catch(() => {});
                res.writeHead(200);
                res.end(JSON.stringify({ approved: true }));
            }
        } catch (e) {
            console.error('[くろかん Bot] 処理エラー:', e.message);
            res.writeHead(500);
            res.end(JSON.stringify({ approved: true }));
        }
    });
}

// --- 起動 ---
client.login(BOT_TOKEN);

// --- 終了処理 ---
process.on('SIGINT', () => { client.destroy(); process.exit(0); });
process.on('SIGTERM', () => { client.destroy(); process.exit(0); });
