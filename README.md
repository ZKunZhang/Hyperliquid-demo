# Hyperliquid 盘口实验室

使用 Node.js 24，无需安装依赖。项目根目录运行 `npm start`，打开 http://127.0.0.1:5173 。按 Ctrl+C 停止。修改代码后重启服务并刷新页面。

## 跟着一次请求读代码

1. 关闭自动刷新，在浏览器开发者工具 Network 面板点击「获取快照」。从 public/app.js 的 load() 开始看，浏览器发起 `GET /api/book?coin=BTC`。
2. server.js 的 getBook() 将币种放进 `{"type":"l2Book","coin":"BTC"}`，向 Hyperliquid 主网公开的 [info 接口](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint) 发起 POST。只支持 BTC、ETH、SOL。无需钱包或 API Key，仍受[官方限流](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/rate-limits-and-user-limits)约束。
3. 展开页面上的 JSON。拿 levels[0][0].px 和 levels[1][0].px 算平均值，对照中间价。中间价不是成交价。后端用 JavaScript Number，显示和计算精度适用于行情演示，不用于资金结算。
4. 每次成功查询会把摘要存进 lab.sqlite 的 snapshots 表，按币种和快照时间去重，每币种保留最近 1000 条。浏览器再调用 `GET /api/history?coin=BTC` 读取最近 10 条。关掉页面后不会后台采集。
5. 断网后点击获取快照，观察错误和旧数据提示。恢复网络后手动重试，重新勾选自动刷新。上游超时返回 504，其他上游失败返回 502。

运行 `npm test` 会启动独立服务并使用内存数据库，需联网查询一次真实 BTC 盘口。服务仅监听本机，无交易或签名功能。
