# 易经问道 · 版本二：升级版视觉

在原网站的暗金气质上重新设计的版本（对应画布上的方向四）。两个版本共用同一套后端（api/、lib/）和卦爻数据，只有 public/ 里的页面不同。

## 部署到 Vercel（新建一个项目，旧网站不受影响）

1. 把这个文件夹上传到一个新的 GitHub 仓库，或者在文件夹里运行 `npx vercel`。
2. 在 Vercel 导入时，Framework Preset 选 **Other**，其他保持默认。
3. 在项目的 Settings → Environment Variables 里添加：
   - `ANTHROPIC_API_KEY`：必填，你的 Claude API Key
   - `ALLOWED_ORIGINS`：选填，绑定了自己的域名时填，如 `https://example.com`
   - `RATE_LIMIT`：选填，每个 IP 每分钟最多请求几次，默认 8
   - `CLAUDE_MODEL`：选填，默认 `claude-sonnet-5-5`
4. 添加环境变量后点一次 Redeploy。

## 文件说明

- `public/index.html`：页面
- `public/app.js`：页面逻辑（起卦动画、流式显示、追问、问卦记录、卦典、今日一卦）
- `public/hexagrams.js`：六十四卦数据，卦辞已按通行本补全
- `public/iching-core.js`：起卦概率、本卦变卦推导、朱熹变占取断规则（前后端共用）
- `lib/prompts.js`：解卦、追问、今日一卦的提示词，要调解读风格就改这里
- `lib/guard.js`：来源校验和限流
- `lib/anthropic.js`：调用 Claude，模型和联网搜索在这里锁定
- `api/reading.js`：起卦解读（流式）
- `api/followup.js`：追问，每卦最多 3 次
- `api/daily.js`：今日一卦，同一天的结果由 Vercel CDN 缓存，没人点开就不调用
